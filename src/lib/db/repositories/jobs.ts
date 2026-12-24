import "server-only";

import {
  deterministicId,
  getRow,
  listRows,
  newId,
  nowIso,
  patchRow,
  removeRow,
  saveRow,
  withTransaction,
  type Row,
} from "@/lib/db/firestore";
import { AppError } from "@/lib/errors";
import { makeJobDedupeKey } from "@/lib/jobs/normalise";
import type {
  EmploymentType,
  JobSearchFilters,
  JobSourceProviderId,
  JobStatus,
  NormalisedJob,
  RemoteStatus,
  SourceConfig,
} from "@/lib/jobs/types";

export type JobSourceRecord = {
  id: string;
  userId: string;
  provider: JobSourceProviderId;
  displayName: string;
  config: SourceConfig;
  enabled: boolean;
  lastSyncedAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type JobRecord = NormalisedJob & {
  id: string;
  userId: string;
  sourceId: string;
  dedupeKey: string;
  status: JobStatus;
  lastCheckedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type DiscoveryRunRecord = {
  id: string;
  userId: string;
  sourceId: string | null;
  status: "running" | "succeeded" | "failed";
  jobsFound: number;
  jobsNew: number;
  jobsUpdated: number;
  warnings: string[];
  startedAt: Date;
  completedAt: Date | null;
};

function asString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function asJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

function asDate(value: unknown): Date | null {
  return value ? new Date(String(value)) : null;
}

function toSource(row: Row): JobSourceRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    provider: String(row.provider) as JobSourceProviderId,
    displayName: String(row.display_name),
    config: asJson<SourceConfig>(row.config, {}),
    enabled: Boolean(row.enabled),
    lastSyncedAt: asDate(row.last_synced_at),
    lastError: asString(row.last_error),
    createdAt: asDate(row.created_at) ?? new Date(),
    updatedAt: asDate(row.updated_at) ?? new Date(),
  };
}

export function toJob(row: Row): JobRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    sourceId: String(row.source_id),
    sourceIdentifier: String(row.source_identifier),
    dedupeKey: String(row.dedupe_key),
    title: String(row.title),
    employer: String(row.employer),
    description: String(row.description ?? ""),
    responsibilities: asJson<string[]>(row.responsibilities, []),
    requiredSkills: asJson<string[]>(row.required_skills, []),
    preferredSkills: asJson<string[]>(row.preferred_skills, []),
    location: asString(row.location),
    remoteStatus: String(row.remote_status) as RemoteStatus,
    salaryMin:
      row.salary_min === null || row.salary_min === undefined
        ? null
        : Number(row.salary_min),
    salaryMax:
      row.salary_max === null || row.salary_max === undefined
        ? null
        : Number(row.salary_max),
    salaryCurrency: asString(row.salary_currency),
    salaryPeriod: asString(row.salary_period),
    salaryText: asString(row.salary_text),
    employmentType: asString(row.employment_type) as EmploymentType | null,
    experienceLevel: asString(row.experience_level),
    experienceYears:
      row.experience_years === null || row.experience_years === undefined
        ? null
        : Number(row.experience_years),
    industry: asString(row.industry),
    postedAt: asString(row.posted_at),
    applicationDeadline: asString(row.application_deadline),
    applicationUrl: String(row.application_url),
    sourceMetadata: asJson<Record<string, unknown>>(row.source_metadata, {}),
    status: String(row.status) as JobStatus,
    lastCheckedAt: asDate(row.last_checked_at),
    createdAt: asDate(row.created_at) ?? new Date(),
    updatedAt: asDate(row.updated_at) ?? new Date(),
  };
}

function toRun(row: Row): DiscoveryRunRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    sourceId: asString(row.source_id),
    status: String(row.status) as DiscoveryRunRecord["status"],
    jobsFound: Number(row.jobs_found ?? 0),
    jobsNew: Number(row.jobs_new ?? 0),
    jobsUpdated: Number(row.jobs_updated ?? 0),
    warnings: asJson<string[]>(row.warnings, []),
    startedAt: asDate(row.started_at) ?? new Date(),
    completedAt: asDate(row.completed_at),
  };
}

export async function createSource(input: {
  userId: string;
  provider: JobSourceProviderId;
  displayName: string;
  config: SourceConfig;
}): Promise<JobSourceRecord> {
  const id = newId();
  const row = await saveRow(input.userId, "jobSources", id, {
    user_id: input.userId,
    provider: input.provider,
    display_name: input.displayName,
    config: input.config ?? {},
    enabled: true,
    last_synced_at: null,
    last_error: null,
  });
  return toSource(row);
}

export async function listSources(userId: string): Promise<JobSourceRecord[]> {
  const rows = await listRows(userId, "jobSources", {
    orderBy: "created_at",
    direction: "desc",
  });
  return rows.map(toSource);
}

export async function getSource(
  userId: string,
  sourceId: string,
): Promise<JobSourceRecord> {
  const row = await getRow(userId, "jobSources", sourceId);
  if (!row || asString(row.user_id) !== userId) {
    throw new AppError("NOT_FOUND", "Job source not found.");
  }
  return toSource(row);
}

export async function setSourceEnabled(
  userId: string,
  sourceId: string,
  enabled: boolean,
): Promise<JobSourceRecord> {
  const existing = await getRow(userId, "jobSources", sourceId);
  if (!existing || asString(existing.user_id) !== userId) {
    throw new AppError("NOT_FOUND", "Job source not found.");
  }
  const row = await patchRow(userId, "jobSources", sourceId, { enabled });
  if (!row) throw new AppError("NOT_FOUND", "Job source not found.");
  return toSource(row);
}

export async function deleteSource(userId: string, sourceId: string): Promise<void> {
  const existing = await getRow(userId, "jobSources", sourceId);
  if (!existing || asString(existing.user_id) !== userId) {
    throw new AppError("NOT_FOUND", "Job source not found.");
  }
  await removeRow(userId, "jobSources", sourceId);
}

export async function markSourceSync(
  userId: string,
  sourceId: string,
  error: string | null,
): Promise<void> {
  const existing = await getRow(userId, "jobSources", sourceId);
  if (!existing || asString(existing.user_id) !== userId) return;
  await patchRow(userId, "jobSources", sourceId, {
    last_synced_at: nowIso(),
    last_error: error,
  });
}

export async function createRun(input: {
  userId: string;
  sourceId: string | null;
}): Promise<DiscoveryRunRecord> {
  const id = newId();
  const row = await saveRow(input.userId, "jobDiscoveryRuns", id, {
    user_id: input.userId,
    source_id: input.sourceId,
    status: "running",
    jobs_found: 0,
    jobs_new: 0,
    jobs_updated: 0,
    warnings: [],
    started_at: nowIso(),
    completed_at: null,
  });
  return toRun(row);
}

export async function completeRun(
  userId: string,
  runId: string,
  input: {
    status: "succeeded" | "failed";
    jobsFound: number;
    jobsNew: number;
    jobsUpdated: number;
    warnings: string[];
  },
): Promise<void> {
  const existing = await getRow(userId, "jobDiscoveryRuns", runId);
  if (!existing || asString(existing.user_id) !== userId) return;
  await patchRow(userId, "jobDiscoveryRuns", runId, {
    status: input.status,
    jobs_found: input.jobsFound,
    jobs_new: input.jobsNew,
    jobs_updated: input.jobsUpdated,
    warnings: input.warnings,
    completed_at: nowIso(),
  });
}

export async function listRuns(
  userId: string,
  limit = 20,
): Promise<DiscoveryRunRecord[]> {
  const rows = await listRows(userId, "jobDiscoveryRuns", {
    orderBy: "started_at",
    direction: "desc",
    limit,
  });
  return rows.map(toRun);
}

export async function upsertJobs(
  userId: string,
  sourceId: string,
  jobs: NormalisedJob[],
): Promise<{ newCount: number; updatedCount: number }> {
  let newCount = 0;
  let updatedCount = 0;

  await withTransaction(async (tx) => {
    // Firestore transactions require ALL reads before ANY writes.
    const planned = jobs.map((job) => {
      const dedupeKey = makeJobDedupeKey(
        job.sourceIdentifier,
        job.applicationUrl,
        sourceId,
      );
      const id = deterministicId(userId, dedupeKey);
      return { job, dedupeKey, id };
    });

    const existingRows = await Promise.all(
      planned.map((item) => tx.get(userId, "jobs", item.id)),
    );

    for (let index = 0; index < planned.length; index += 1) {
      const { job, dedupeKey, id } = planned[index];
      const existing = existingRows[index];
      if (existing) updatedCount += 1;
      else newCount += 1;

      tx.set(userId, "jobs", id, {
        ...(existing ?? {}),
        user_id: userId,
        source_id: sourceId,
        source_identifier: job.sourceIdentifier,
        dedupe_key: dedupeKey,
        title: job.title,
        employer: job.employer,
        description: job.description,
        responsibilities: job.responsibilities,
        required_skills: job.requiredSkills,
        preferred_skills: job.preferredSkills,
        location: job.location,
        remote_status: job.remoteStatus,
        salary_min: job.salaryMin,
        salary_max: job.salaryMax,
        salary_currency: job.salaryCurrency,
        salary_period: job.salaryPeriod,
        salary_text: job.salaryText,
        employment_type: job.employmentType,
        experience_level: job.experienceLevel,
        experience_years: job.experienceYears,
        industry: job.industry,
        posted_at: job.postedAt,
        application_deadline: job.applicationDeadline,
        application_url: job.applicationUrl,
        source_metadata: job.sourceMetadata,
        status: "active",
        last_checked_at: nowIso(),
      });
    }
  });

  return { newCount, updatedCount };
}

function includesText(haystack: unknown, needle: string): boolean {
  return String(haystack ?? "")
    .toLowerCase()
    .includes(needle);
}

export async function listJobs(
  userId: string,
  filters: JobSearchFilters,
): Promise<{ jobs: JobRecord[]; total: number }> {
  const rows = await listRows(userId, "jobs", { where: { status: filters.status } });

  const keywords = filters.keywords?.toLowerCase();
  const title = filters.title?.toLowerCase();
  const employer = filters.employer?.toLowerCase();
  const location = filters.location?.toLowerCase();

  const filtered = rows.filter((row) => {
    if (asString(row.user_id) !== userId) return false;
    if (keywords) {
      const matchesKeyword =
        includesText(row.title, keywords) ||
        includesText(row.employer, keywords) ||
        includesText(row.description, keywords);
      if (!matchesKeyword) return false;
    }
    if (title && !includesText(row.title, title)) return false;
    if (employer && !includesText(row.employer, employer)) return false;
    if (location && !includesText(row.location, location)) return false;
    if (filters.remoteStatus && asString(row.remote_status) !== filters.remoteStatus)
      return false;
    if (
      filters.employmentType &&
      asString(row.employment_type) !== filters.employmentType
    ) {
      return false;
    }
    if (filters.minSalary !== undefined) {
      const salaryMax =
        row.salary_max === null || row.salary_max === undefined
          ? null
          : Number(row.salary_max);
      if (salaryMax === null || salaryMax < filters.minSalary) return false;
    }
    if (filters.postedAfter) {
      const postedAt = asString(row.posted_at);
      if (!postedAt || postedAt < filters.postedAfter) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    const postedA = asString(a.posted_at);
    const postedB = asString(b.posted_at);
    if (postedA !== postedB) {
      if (postedA === null) return 1;
      if (postedB === null) return -1;
      return postedB.localeCompare(postedA);
    }
    const createdA = asString(a.created_at) ?? "";
    const createdB = asString(b.created_at) ?? "";
    return createdB.localeCompare(createdA);
  });

  const offset = filters.offset ?? 0;
  const limit = filters.limit ?? 20;
  return {
    jobs: filtered.slice(offset, offset + limit).map(toJob),
    total: filtered.length,
  };
}

export async function getJob(userId: string, jobId: string): Promise<JobRecord> {
  const row = await getRow(userId, "jobs", jobId);
  if (!row || asString(row.user_id) !== userId) {
    throw new AppError("NOT_FOUND", "Job not found.");
  }
  return toJob(row);
}

export async function updateJobStatus(
  userId: string,
  jobId: string,
  status: JobStatus,
  reason?: string,
): Promise<JobRecord> {
  const existing = await getRow(userId, "jobs", jobId);
  if (!existing || asString(existing.user_id) !== userId) {
    throw new AppError("NOT_FOUND", "Job not found.");
  }
  const sourceMetadata = asJson<Record<string, unknown>>(existing.source_metadata, {});
  const row = await patchRow(userId, "jobs", jobId, {
    status,
    source_metadata: { ...sourceMetadata, statusReason: reason ?? null },
    last_checked_at: nowIso(),
  });
  if (!row) throw new AppError("NOT_FOUND", "Job not found.");
  return toJob(row);
}

export async function listActiveJobsForSource(
  userId: string,
  sourceId: string,
  limit: number,
): Promise<JobRecord[]> {
  const rows = await listRows(userId, "jobs", {
    where: { source_id: sourceId, status: "active" },
  });
  rows.sort((a, b) => {
    const checkedA = asString(a.last_checked_at);
    const checkedB = asString(b.last_checked_at);
    if (checkedA !== checkedB) {
      if (checkedA === null) return -1; // NULLS FIRST
      if (checkedB === null) return 1;
      return checkedA.localeCompare(checkedB);
    }
    const createdA = asString(a.created_at) ?? "";
    const createdB = asString(b.created_at) ?? "";
    return createdA.localeCompare(createdB);
  });
  return rows.slice(0, limit).map(toJob);
}
