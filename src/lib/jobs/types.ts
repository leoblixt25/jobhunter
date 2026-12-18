import { z } from "zod";

export const jobSourceProviderIds = ["greenhouse", "lever", "manual_feed"] as const;
export type JobSourceProviderId = (typeof jobSourceProviderIds)[number];

export const jobStatuses = ["active", "expired", "closed", "unknown"] as const;
export type JobStatus = (typeof jobStatuses)[number];

export const remoteStatuses = ["remote", "hybrid", "onsite", "unknown"] as const;
export type RemoteStatus = (typeof remoteStatuses)[number];

export const employmentTypes = [
  "full_time",
  "part_time",
  "contract",
  "internship",
  "temporary",
  "other",
] as const;
export type EmploymentType = (typeof employmentTypes)[number];

/** One normalised job. Every field comes from a source; nothing is inferred as a candidate claim. */
export const normalisedJobSchema = z.object({
  sourceIdentifier: z.string().trim().min(1),
  title: z.string().trim().min(1).max(300),
  employer: z.string().trim().min(1).max(300),
  description: z.string().trim().max(100_000).default(""),
  responsibilities: z.array(z.string().trim().min(1).max(2000)).default([]),
  requiredSkills: z.array(z.string().trim().min(1).max(160)).default([]),
  preferredSkills: z.array(z.string().trim().min(1).max(160)).default([]),
  location: z.string().trim().max(300).nullable().default(null),
  remoteStatus: z.enum(remoteStatuses).default("unknown"),
  salaryMin: z.number().nonnegative().nullable().default(null),
  salaryMax: z.number().nonnegative().nullable().default(null),
  salaryCurrency: z.string().trim().max(10).nullable().default(null),
  salaryPeriod: z.string().trim().max(20).nullable().default(null),
  salaryText: z.string().trim().max(300).nullable().default(null),
  employmentType: z.enum(employmentTypes).nullable().default(null),
  experienceLevel: z.string().trim().max(120).nullable().default(null),
  experienceYears: z.number().nonnegative().nullable().default(null),
  industry: z.string().trim().max(160).nullable().default(null),
  postedAt: z.string().trim().max(60).nullable().default(null),
  applicationDeadline: z.string().trim().max(60).nullable().default(null),
  applicationUrl: z
    .string()
    .trim()
    .url()
    .refine((value) => value.startsWith("https://") || value.startsWith("http://"), {
      message: "Application URL must use HTTP(S).",
    }),
  sourceMetadata: z.record(z.unknown()).default({}),
});

export type NormalisedJob = z.infer<typeof normalisedJobSchema>;

export const jobSearchFiltersSchema = z.object({
  keywords: z.string().trim().max(200).optional(),
  title: z.string().trim().max(160).optional(),
  location: z.string().trim().max(160).optional(),
  remoteStatus: z.enum(remoteStatuses).optional(),
  employmentType: z.enum(employmentTypes).optional(),
  minSalary: z.number().nonnegative().optional(),
  postedAfter: z.string().trim().max(60).optional(),
  employer: z.string().trim().max(160).optional(),
  status: z.enum(jobStatuses).default("active"),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

export type JobSearchFilters = z.infer<typeof jobSearchFiltersSchema>;

export const sourceConfigSchemas = {
  greenhouse: z.object({
    boardToken: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(
        /^[a-zA-Z0-9-]+$/,
        "Use only letters, numbers, and hyphens in the board token.",
      ),
    employerName: z.string().trim().min(1).max(300).optional(),
  }),
  lever: z.object({
    company: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(
        /^[a-zA-Z0-9-]+$/,
        "Use only letters, numbers, and hyphens in the company name.",
      ),
    employerName: z.string().trim().min(1).max(300).optional(),
  }),
  manual_feed: z.object({
    feedUrl: z
      .string()
      .trim()
      .url()
      .refine((value) => value.startsWith("https://"), {
        message: "Use an HTTPS URL for an authorised JSON feed.",
      })
      .refine(
        (value) => {
          const url = new URL(value);
          return !url.username && !url.password;
        },
        {
          message: "Do not embed credentials in the feed URL.",
        },
      ),
    defaultEmployer: z.string().trim().min(1).max(300).optional(),
  }),
};

export type SourceConfig = Record<string, unknown>;

export type ProviderSearchQuery = {
  keywords?: string;
  title?: string;
  location?: string;
  limit: number;
  offset: number;
};

export type ProviderSearchResult = {
  jobs: NormalisedJob[];
  /** Offset of the next page, or null when the provider returned every match. */
  nextOffset: number | null;
  warnings: string[];
};

export type JobStatusResult = {
  status: JobStatus;
  reason?: string;
};

export type JobSourceContext = {
  fetch: typeof fetch;
  signal?: AbortSignal;
  /** Optional per-source throttle; adapters call this before each HTTP request. */
  throttle?: (key: string) => Promise<void>;
};

/** Standard provider interface. Adapters only use documented public/authorised endpoints. */
export interface JobSourceProvider {
  readonly id: JobSourceProviderId;
  searchJobs(
    config: SourceConfig,
    query: ProviderSearchQuery,
    context: JobSourceContext,
  ): Promise<ProviderSearchResult>;
  getJobDetails(
    config: SourceConfig,
    sourceIdentifier: string,
    context: JobSourceContext,
  ): Promise<NormalisedJob | null>;
  normaliseJob(raw: unknown, config: SourceConfig): NormalisedJob;
  getApplicationUrl(job: NormalisedJob): string;
  checkJobStatus(
    job: NormalisedJob,
    config: SourceConfig,
    context: JobSourceContext,
  ): Promise<JobStatusResult>;
}
