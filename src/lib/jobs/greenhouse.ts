import { z } from "zod";
import { AppError } from "@/lib/errors";
import {
  detectEmploymentType,
  detectRemoteStatus,
  extractSectionBullets,
  firstText,
  htmlToText,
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
  id: z.union([z.string(), z.number()]).transform(String),
  title: z.string().min(1),
  absolute_url: z.string().url().optional(),
  content: z.string().optional().nullable(),
  updated_at: z.string().optional().nullable(),
  first_published: z.string().optional().nullable(),
  location: z
    .object({ name: z.string().optional().nullable() })
    .partial()
    .optional()
    .nullable(),
  company: z
    .object({ name: z.string().optional().nullable() })
    .partial()
    .optional()
    .nullable(),
  metadata: z.record(z.unknown()).optional().nullable(),
});

const responseSchema = z.object({ jobs: z.array(rawJobSchema).default([]) });

type RawJob = z.infer<typeof rawJobSchema>;

function boardToken(config: SourceConfig): string {
  const parsed = z.object({ boardToken: z.string().min(1) }).safeParse(config);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Greenhouse board token is not configured.");
  }
  return parsed.data.boardToken;
}

function metadataText(metadata: RawJob["metadata"]): string {
  if (!metadata) return "";
  return Object.entries(metadata)
    .map(
      ([key, value]) =>
        `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`,
    )
    .join("\n");
}

function deadlineFrom(text: string): string | null {
  const match = text.match(
    /\b(?:apply by|deadline|applications close|closing date)\s*[:\-]?\s*([A-Za-z]+\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2})/i,
  );
  return match ? parseDate(match[1]) : null;
}

/** Greenhouse public boards API adapter (documented, unauthenticated read-only endpoint). */
export class GreenhouseProvider implements JobSourceProvider {
  readonly id = "greenhouse" as const;

  normaliseJob(raw: unknown, config: SourceConfig): NormalisedJob {
    const job = rawJobSchema.parse(raw);
    const description = htmlToText(job.content ?? "");
    const searchable = [
      job.title,
      description,
      job.location?.name ?? "",
      metadataText(job.metadata),
    ].join("\n");
    const sections = extractSectionBullets(description);
    const salary = parseSalary(
      [job.metadata?.salary, job.metadata?.compensation, description].find(
        (value): value is string => typeof value === "string" && value.length > 0,
      ),
    );
    const applicationUrl =
      job.absolute_url ??
      `https://boards.greenhouse.io/${boardToken(config)}/jobs/${job.id}`;

    return normalisedJobSchema.parse({
      sourceIdentifier: job.id,
      title: job.title.trim(),
      employer:
        firstText(
          job.company?.name,
          typeof config.employerName === "string" ? config.employerName : null,
          boardToken(config),
        ) ?? boardToken(config),
      description,
      responsibilities: sections.responsibilities,
      requiredSkills: [
        ...new Set([...normaliseSkills(description), ...sections.required]),
      ].slice(0, 60),
      preferredSkills: sections.preferred,
      location: job.location?.name?.trim() ?? null,
      remoteStatus: detectRemoteStatus(searchable),
      salaryMin: salary.min,
      salaryMax: salary.max,
      salaryCurrency: salary.currency,
      salaryPeriod: salary.period,
      salaryText: salary.text,
      employmentType: detectEmploymentType(searchable),
      experienceLevel:
        toUniqueStrings(
          [job.metadata?.experience_level, job.metadata?.seniority],
          1,
        )[0] ?? null,
      experienceYears: null,
      industry:
        toUniqueStrings([job.metadata?.industry, job.metadata?.department], 1)[0] ?? null,
      postedAt: parseDate(job.first_published ?? job.updated_at),
      applicationDeadline: deadlineFrom(searchable),
      applicationUrl,
      sourceMetadata: {
        updatedAt: parseDate(job.updated_at),
        metadata: job.metadata ?? {},
      },
    });
  }

  private endpoint(config: SourceConfig, suffix = ""): string {
    return `https://boards-api.greenhouse.io/v1/boards/${boardToken(config)}/jobs${suffix}`;
  }

  private async request<T>(
    config: SourceConfig,
    context: JobSourceContext,
    suffix: string,
  ): Promise<T> {
    const options: SourceFetchOptions = {
      url: `${this.endpoint(config, suffix)}?content=true`,
      sourceKey: `greenhouse:${boardToken(config)}`,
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
    const payload = responseSchema.parse(
      await this.request<unknown>(config, context, ""),
    );
    const all = payload.jobs.map((job) => this.normaliseJob(job, config));
    const warnings: string[] = [];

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

    const page = filtered.slice(query.offset, query.offset + query.limit);
    if (all.length > 500) {
      warnings.push("Large board response truncated by client-side pagination.");
    }
    return {
      jobs: page,
      nextOffset:
        query.offset + query.limit < filtered.length ? query.offset + query.limit : null,
      warnings,
    };
  }

  async getJobDetails(
    config: SourceConfig,
    sourceIdentifier: string,
    context: JobSourceContext,
  ): Promise<NormalisedJob | null> {
    if (!/^\d+$/.test(sourceIdentifier)) {
      throw new AppError("VALIDATION_ERROR", "Invalid Greenhouse job identifier.");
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
    if (!details) return { status: "expired", reason: "Job posting returned 404." };
    if (details.sourceMetadata.status === "closed") {
      return { status: "closed", reason: "Greenhouse marks the posting as closed." };
    }
    return { status: "active" };
  }
}
