import "server-only";

import { getServerEnv } from "@/env";
import { currentUserId } from "@/lib/documents/service";
import {
  completeRun,
  createRun,
  getJob,
  getSource,
  listActiveJobsForSource,
  listJobs,
  listSources,
  markSourceSync,
  updateJobStatus,
  upsertJobs,
  type JobRecord,
} from "@/lib/db/repositories/jobs";
import { AppError } from "@/lib/errors";
import { getSourceRateLimiter } from "./http";
import { getJobSourceProvider } from "./registry";
import {
  sourceConfigSchemas,
  type JobSearchFilters,
  type JobSourceContext,
  type JobSourceProvider,
  type NormalisedJob,
  type SourceConfig,
} from "./types";

export type SourceSearchOutcome = {
  sourceId: string;
  provider: string;
  status: "succeeded" | "failed";
  jobsFound: number;
  jobsNew: number;
  jobsUpdated: number;
  warnings: string[];
  error?: string;
};

export type JobSearchResult = {
  jobs: JobRecord[];
  total: number;
  sources: SourceSearchOutcome[];
  warnings: string[];
};

function messageOf(error: unknown): string {
  return error instanceof AppError ? error.message : "Unexpected job source error.";
}

async function fetchProviderJobs(
  provider: JobSourceProvider,
  config: SourceConfig,
  filters: JobSearchFilters,
  context: JobSourceContext,
): Promise<{ jobs: NormalisedJob[]; warnings: string[] }> {
  const env = getServerEnv();
  const pageSize = Math.min(100, Math.max(filters.limit, 20));
  const jobsByIdentifier = new Map<string, NormalisedJob>();
  const warnings: string[] = [];
  let offset: number | null = 0;
  let pages = 0;

  while (offset !== null && pages < env.JOB_SOURCE_MAX_PAGES) {
    const result = await provider.searchJobs(
      config,
      {
        keywords: filters.keywords,
        title: filters.title,
        location: filters.location,
        limit: pageSize,
        offset,
      },
      context,
    );
    for (const job of result.jobs) jobsByIdentifier.set(job.sourceIdentifier, job);
    warnings.push(...result.warnings);
    pages += 1;

    if (result.nextOffset === null || result.nextOffset <= offset) {
      offset = null;
      break;
    }
    offset = result.nextOffset;
  }

  if (offset !== null) {
    warnings.push(
      `Search stopped after ${pages} pages to respect the configured page limit.`,
    );
  }

  return { jobs: [...jobsByIdentifier.values()], warnings };
}

export async function runJobSearch(
  userId: string,
  filters: JobSearchFilters,
  options: { sourceIds?: string[]; checkExpired?: boolean } = {},
): Promise<JobSearchResult> {
  const allSources = await listSources(userId);
  const sources = allSources.filter(
    (source) =>
      source.enabled && (!options.sourceIds || options.sourceIds.includes(source.id)),
  );
  const warnings: string[] = [];
  if (sources.length === 0) {
    warnings.push(
      "No enabled job sources are configured. Add an authorised source to discover jobs.",
    );
  }

  const outcomes: SourceSearchOutcome[] = [];
  const limiter = getSourceRateLimiter();

  for (const source of sources) {
    const run = await createRun({ userId, sourceId: source.id });
    try {
      const config = sourceConfigSchemas[source.provider].parse(source.config);
      const provider = getJobSourceProvider(source.provider);
      const context: JobSourceContext = {
        fetch,
        throttle: (key) => limiter.acquire(key),
      };
      const { jobs: page, warnings: providerWarnings } = await fetchProviderJobs(
        provider,
        config,
        filters,
        context,
      );
      const seenIdentifiers = new Set(page.map((job) => job.sourceIdentifier));

      const { newCount, updatedCount } = await upsertJobs(userId, source.id, page);
      await markSourceSync(userId, source.id, null);

      if (options.checkExpired) {
        const limit = Math.min(
          getServerEnv().JOB_SOURCE_MAX_EXPIRY_CHECKS,
          Math.max(0, page.length),
        );
        const candidates = (
          await listActiveJobsForSource(userId, source.id, limit)
        ).filter((job) => !seenIdentifiers.has(job.sourceIdentifier));
        for (const candidate of candidates) {
          try {
            const status = await provider.checkJobStatus(candidate, config, {
              fetch,
              throttle: (key) => limiter.acquire(key),
            });
            if (status.status !== "active") {
              await updateJobStatus(userId, candidate.id, status.status, status.reason);
              providerWarnings.push(
                `${candidate.title}: ${status.reason ?? status.status}`,
              );
            }
          } catch (error) {
            providerWarnings.push(
              `${candidate.title}: status check failed (${messageOf(error)})`,
            );
          }
        }
      }

      await completeRun(userId, run.id, {
        status: "succeeded",
        jobsFound: page.length,
        jobsNew: newCount,
        jobsUpdated: updatedCount,
        warnings: providerWarnings,
      });
      outcomes.push({
        sourceId: source.id,
        provider: source.provider,
        status: "succeeded",
        jobsFound: page.length,
        jobsNew: newCount,
        jobsUpdated: updatedCount,
        warnings: providerWarnings,
      });
    } catch (error) {
      const message = messageOf(error);
      await markSourceSync(userId, source.id, message);
      await completeRun(userId, run.id, {
        status: "failed",
        jobsFound: 0,
        jobsNew: 0,
        jobsUpdated: 0,
        warnings: [message],
      });
      outcomes.push({
        sourceId: source.id,
        provider: source.provider,
        status: "failed",
        jobsFound: 0,
        jobsNew: 0,
        jobsUpdated: 0,
        warnings: [],
        error: message,
      });
      warnings.push(`${source.displayName}: ${message}`);
    }
  }

  const result = await listJobs(userId, filters);
  return { jobs: result.jobs, total: result.total, sources: outcomes, warnings };
}

export async function refreshJobStatus(
  userId: string,
  jobId: string,
): Promise<JobRecord> {
  const job = await getJob(userId, jobId);
  const source = await getSource(userId, job.sourceId);
  const config = sourceConfigSchemas[source.provider].parse(source.config);
  const provider = getJobSourceProvider(source.provider);
  const status = await provider.checkJobStatus(job, config, {
    fetch,
    throttle: (key) => getSourceRateLimiter().acquire(key),
  });
  return updateJobStatus(userId, jobId, status.status, status.reason);
}

export { currentUserId };
