import { z } from "zod";
import { AppError } from "@/lib/errors";
import {
  detectEmploymentType,
  detectRemoteStatus,
  firstText,
  parseDate,
  parseSalary,
  toUniqueStrings,
} from "./normalise";
import { fetchSourceJson, type SourceFetchOptions } from "./http";
import {
  normalisedJobSchema,
  type JobSourceContext,
  type JobSourceProvider,
  type JobStatusResult,
  type NormalisedJob,
  type ProviderSearchQuery,
  type ProviderSearchResult,
  type SourceConfig,
} from "./types";

/**
 * Explicit JSON feed supplied by the user for an employer career page.
 * This adapter never scrapes HTML or bypasses access restrictions.
 */
const feedJobSchema = z
  .object({
    id: z.union([z.string(), z.number()]).transform(String).optional(),
    title: z.string().min(1),
    employer: z.string().optional().nullable(),
    description: z.string().optional().nullable(),
    url: z.string().url(),
    location: z.string().optional().nullable(),
    remote: z.enum(["remote", "hybrid", "onsite", "unknown"]).optional(),
    employmentType: z
      .enum(["full_time", "part_time", "contract", "internship", "temporary", "other"])
      .optional(),
    salaryMin: z.number().nonnegative().optional().nullable(),
    salaryMax: z.number().nonnegative().optional().nullable(),
    salaryCurrency: z.string().optional().nullable(),
    salaryText: z.string().optional().nullable(),
    responsibilities: z.array(z.string()).optional(),
    requiredSkills: z.array(z.string()).optional(),
    preferredSkills: z.array(z.string()).optional(),
    experienceLevel: z.string().optional().nullable(),
    experienceYears: z.number().nonnegative().optional().nullable(),
    industry: z.string().optional().nullable(),
    postedAt: z.string().optional().nullable(),
    applicationDeadline: z.string().optional().nullable(),
    status: z.enum(["active", "expired", "closed", "unknown"]).optional(),
  })
  .passthrough();

type FeedJob = z.infer<typeof feedJobSchema>;

const feedSchema = z.union([
  z.array(feedJobSchema),
  z.object({ jobs: z.array(feedJobSchema).default([]) }),
]);

function feedUrl(config: SourceConfig): string {
  const parsed = z
    .object({ feedUrl: z.string().url().startsWith("https://") })
    .safeParse(config);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      "An authorised HTTPS JSON feed URL is required.",
    );
  }
  return parsed.data.feedUrl;
}

function textFor(job: FeedJob): string {
  return [job.title, job.description ?? "", ...(job.responsibilities ?? [])].join("\n");
}

export class ManualFeedProvider implements JobSourceProvider {
  readonly id = "manual_feed" as const;

  normaliseJob(raw: unknown, config: SourceConfig): NormalisedJob {
    const job = feedJobSchema.parse(raw);
    const description = (job.description ?? "").trim();
    const searchable = textFor(job);
    const salary = parseSalary(job.salaryText ?? "");
    const identifier =
      job.id ??
      `${job.employer ?? ""}|${job.title}|${job.url}`.toLowerCase().replace(/\s+/g, "-");

    return normalisedJobSchema.parse({
      sourceIdentifier: identifier,
      title: job.title.trim(),
      employer:
        firstText(
          job.employer,
          typeof config.defaultEmployer === "string" ? config.defaultEmployer : null,
        ) ?? "Employer not specified",
      description,
      responsibilities: toUniqueStrings(job.responsibilities ?? []),
      requiredSkills: toUniqueStrings(job.requiredSkills ?? []),
      preferredSkills: toUniqueStrings(job.preferredSkills ?? []),
      location: job.location?.trim() ?? null,
      remoteStatus: job.remote ?? detectRemoteStatus(searchable),
      salaryMin: job.salaryMin ?? salary.min,
      salaryMax: job.salaryMax ?? salary.max,
      salaryCurrency:
        job.salaryCurrency ?? salary.currency ?? (job.salaryText ? "UNKNOWN" : null),
      salaryPeriod: null,
      salaryText: job.salaryText ?? salary.text,
      employmentType: job.employmentType ?? detectEmploymentType(searchable),
      experienceLevel: job.experienceLevel ?? null,
      experienceYears: job.experienceYears ?? null,
      industry: job.industry ?? null,
      postedAt: parseDate(job.postedAt),
      applicationDeadline: parseDate(job.applicationDeadline),
      applicationUrl: job.url,
      sourceMetadata: { declaredStatus: job.status ?? "active" },
    });
  }

  private async load(
    config: SourceConfig,
    context: JobSourceContext,
  ): Promise<NormalisedJob[]> {
    const options: SourceFetchOptions = {
      url: feedUrl(config),
      sourceKey: `manual_feed:${feedUrl(config)}`,
      fetch: context.fetch,
      signal: context.signal,
    };
    const payload = feedSchema.parse(await fetchSourceJson<unknown>(options));
    const jobs = Array.isArray(payload) ? payload : payload.jobs;
    return jobs.map((job) => this.normaliseJob(job, config));
  }

  async searchJobs(
    config: SourceConfig,
    query: ProviderSearchQuery,
    context: JobSourceContext,
  ): Promise<ProviderSearchResult> {
    const all = await this.load(config, context);
    const filtered = all.filter((job) => {
      const haystack = `${job.title} ${job.employer} ${job.description}`.toLowerCase();
      if (query.title && !job.title.toLowerCase().includes(query.title.toLowerCase())) {
        return false;
      }
      if (
        query.location &&
        !(job.location ?? "").toLowerCase().includes(query.location.toLowerCase())
      ) {
        return false;
      }
      if (
        query.keywords &&
        !query.keywords
          .toLowerCase()
          .split(/\s+/)
          .every((word) => haystack.includes(word))
      ) {
        return false;
      }
      return true;
    });

    return {
      jobs: filtered.slice(query.offset, query.offset + query.limit),
      nextOffset:
        query.offset + query.limit < filtered.length ? query.offset + query.limit : null,
      warnings: [],
    };
  }

  async getJobDetails(
    config: SourceConfig,
    sourceIdentifier: string,
    context: JobSourceContext,
  ): Promise<NormalisedJob | null> {
    return (
      (await this.load(config, context)).find(
        (job) => job.sourceIdentifier === sourceIdentifier,
      ) ?? null
    );
  }

  getApplicationUrl(job: NormalisedJob): string {
    return job.applicationUrl;
  }

  async checkJobStatus(
    job: NormalisedJob,
    config: SourceConfig,
    context: JobSourceContext,
  ): Promise<JobStatusResult> {
    const current = await this.getJobDetails(config, job.sourceIdentifier, context);
    if (!current)
      return { status: "expired", reason: "No longer present in the configured feed." };
    const declared = current.sourceMetadata.declaredStatus;
    if (declared === "closed" || declared === "expired") {
      return {
        status: declared,
        reason: "The configured feed marks the job as unavailable.",
      };
    }
    return { status: "active" };
  }
}
