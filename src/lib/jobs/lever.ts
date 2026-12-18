import { z } from "zod";
import { AppError } from "@/lib/errors";
import {
  detectEmploymentType,
  detectRemoteStatus,
  extractSectionBullets,
  firstText,
  normaliseSkills,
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

const rawJobSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  descriptionPlain: z.string().optional().nullable(),
  additionalPlain: z.string().optional().nullable(),
  lists: z
    .array(
      z.object({
        text: z.string().optional().nullable(),
        content: z
          .array(
            z.object({
              text: z.string().optional().nullable(),
            }),
          )
          .optional()
          .nullable(),
      }),
    )
    .optional()
    .nullable(),
  categories: z.record(z.string().optional().nullable()).optional().nullable(),
  createdAt: z.union([z.number(), z.string()]).optional().nullable(),
  applyUrl: z.string().url().optional().nullable(),
  url: z.string().url().optional().nullable(),
});

type RawJob = z.infer<typeof rawJobSchema>;

function companyKey(config: SourceConfig): string {
  const parsed = z.object({ company: z.string().min(1) }).safeParse(config);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Lever company is not configured.");
  }
  return parsed.data.company;
}

function listItems(job: RawJob, pattern: RegExp): string[] {
  return toUniqueStrings(
    (job.lists ?? [])
      .filter((list) => pattern.test(list.text ?? ""))
      .flatMap((list) => (list.content ?? []).map((item) => item.text ?? "")),
  );
}

function deadlineFrom(text: string): string | null {
  const match = text.match(
    /\b(?:apply by|deadline|applications close|closing date)\s*[:\-]?\s*([A-Za-z]+\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2})/i,
  );
  return match ? parseDate(match[1]) : null;
}

/** Lever public postings API adapter (documented, unauthenticated read-only endpoint). */
export class LeverProvider implements JobSourceProvider {
  readonly id = "lever" as const;

  normaliseJob(raw: unknown, config: SourceConfig): NormalisedJob {
    const job = rawJobSchema.parse(raw);
    const description = job.descriptionPlain?.trim() ?? "";
    const listText = (job.lists ?? [])
      .flatMap((list) => [
        list.text ?? "",
        ...(list.content ?? []).map((item) => item.text ?? ""),
      ])
      .filter(Boolean)
      .join("\n");
    const categories = job.categories ?? {};
    const searchable = [
      job.text,
      description,
      listText,
      job.additionalPlain ?? "",
      Object.values(categories).filter(Boolean).join(" "),
    ]
      .filter(Boolean)
      .join("\n");
    const fallback = extractSectionBullets(description);
    const responsibilities = toUniqueStrings([
      ...listItems(job, /responsib|what you(?:'|’)?ll do|your role|duties/i),
      ...fallback.responsibilities,
    ]);
    const required = toUniqueStrings([
      ...listItems(job, /require|qualification|must have|you have/i),
      ...fallback.required,
    ]);
    const preferred = toUniqueStrings([
      ...listItems(job, /preferred|nice to have|bonus|desired/i),
      ...fallback.preferred,
    ]);
    const salary = parseSalary(
      firstText(categories.salary, categories.compensation, description) ?? null,
    );
    const commitment = firstText(categories.commitment, categories.type);
    const applicationUrl =
      job.applyUrl ?? job.url ?? `https://jobs.lever.co/${companyKey(config)}/${job.id}`;
    const created = parseDate(job.createdAt);

    return normalisedJobSchema.parse({
      sourceIdentifier: job.id,
      title: job.text.trim(),
      employer:
        firstText(
          typeof config.employerName === "string" ? config.employerName : null,
          categories.department,
          companyKey(config),
        ) ?? companyKey(config),
      description: searchable,
      responsibilities,
      requiredSkills: [...new Set([...normaliseSkills(description), ...required])].slice(
        0,
        60,
      ),
      preferredSkills: preferred,
      location: firstText(categories.location),
      remoteStatus: detectRemoteStatus(searchable),
      salaryMin: salary.min,
      salaryMax: salary.max,
      salaryCurrency: salary.currency,
      salaryPeriod: salary.period,
      salaryText: salary.text,
      employmentType: detectEmploymentType(commitment ?? searchable),
      experienceLevel:
        toUniqueStrings([categories.level, categories.seniority], 1)[0] ?? null,
      experienceYears: null,
      industry: toUniqueStrings([categories.industry, categories.team], 1)[0] ?? null,
      postedAt: created,
      applicationDeadline: deadlineFrom(searchable),
      applicationUrl,
      sourceMetadata: { categories },
    });
  }

  private endpoint(config: SourceConfig, suffix = ""): string {
    return `https://api.lever.co/v0/postings/${companyKey(config)}${suffix}`;
  }

  private async request<T>(
    config: SourceConfig,
    context: JobSourceContext,
    suffix = "",
  ): Promise<T> {
    const options: SourceFetchOptions = {
      url: `${this.endpoint(config, suffix)}?mode=json`,
      sourceKey: `lever:${companyKey(config)}`,
      fetch: context.fetch,
      signal: context.signal,
    };
    return fetchSourceJson<T>(options);
  }

  async searchJobs(
    config: SourceConfig,
    query: ProviderSearchQuery,
    context: JobSourceContext,
  ): Promise<ProviderSearchResult> {
    const payload = z
      .array(rawJobSchema)
      .parse(await this.request<unknown>(config, context));
    const all = payload.map((job) => this.normaliseJob(job, config));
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
    if (!/^[a-zA-Z0-9_-]+$/.test(sourceIdentifier)) {
      throw new AppError("VALIDATION_ERROR", "Invalid Lever job identifier.");
    }
    try {
      const raw = rawJobSchema.parse(
        await this.request<unknown>(config, context, `/${sourceIdentifier}`),
      );
      return this.normaliseJob(raw, config);
    } catch (error) {
      if (error instanceof AppError && error.code === "NOT_FOUND") return null;
      throw error;
    }
  }

  getApplicationUrl(job: NormalisedJob): string {
    return job.applicationUrl;
  }

  async checkJobStatus(
    job: NormalisedJob,
    config: SourceConfig,
    context: JobSourceContext,
  ): Promise<JobStatusResult> {
    const details = await this.getJobDetails(config, job.sourceIdentifier, context);
    if (!details) return { status: "expired", reason: "Posting is no longer listed." };
    if (details.sourceMetadata.status === "closed") {
      return { status: "closed", reason: "Lever marks the posting as closed." };
    }
    return { status: "active" };
  }
}
