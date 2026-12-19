import "server-only";

import { randomUUID } from "node:crypto";
import { query, transaction } from "@/lib/db/client";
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

type Row = Record<string, unknown>;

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
    salaryMin: row.salary_min === null ? null : Number(row.salary_min),
    salaryMax: row.salary_max === null ? null : Number(row.salary_max),
    salaryCurrency: asString(row.salary_currency),
    salaryPeriod: asString(row.salary_period),
    salaryText: asString(row.salary_text),
    employmentType: asString(row.employment_type) as EmploymentType | null,
    experienceLevel: asString(row.experience_level),
    experienceYears: row.experience_years === null ? null : Number(row.experience_years),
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
  const id = randomUUID();
  const { rows } = await query<Row>(
    `INSERT INTO job_sources (id, user_id, provider, display_name, config)
     VALUES ($1,$2,$3,$4,$5::jsonb) RETURNING *`,
    [id, input.userId, input.provider, input.displayName, JSON.stringify(input.config)],
  );
  return toSource(rows[0]);
}

export async function listSources(userId: string): Promise<JobSourceRecord[]> {
  const { rows } = await query<Row>(
    `SELECT * FROM job_sources WHERE user_id = $1 ORDER BY created_at DESC`,
    [userId],
  );
  return rows.map(toSource);
}

export async function getSource(
  userId: string,
  sourceId: string,
): Promise<JobSourceRecord> {
  const { rows } = await query<Row>(
    `SELECT * FROM job_sources WHERE id = $1 AND user_id = $2`,
    [sourceId, userId],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", "Job source not found.");
  return toSource(rows[0]);
}

export async function setSourceEnabled(
  userId: string,
  sourceId: string,
  enabled: boolean,
): Promise<JobSourceRecord> {
  const { rows } = await query<Row>(
    `UPDATE job_sources SET enabled = $3, updated_at = now()
     WHERE id = $1 AND user_id = $2 RETURNING *`,
    [sourceId, userId, enabled],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", "Job source not found.");
  return toSource(rows[0]);
}

export async function deleteSource(userId: string, sourceId: string): Promise<void> {
  const { rowCount } = await query(
    `DELETE FROM job_sources WHERE id = $1 AND user_id = $2`,
    [sourceId, userId],
  );
  if (!rowCount) throw new AppError("NOT_FOUND", "Job source not found.");
}

export async function markSourceSync(
  userId: string,
  sourceId: string,
  error: string | null,
): Promise<void> {
  await query(
    `UPDATE job_sources
     SET last_synced_at = now(), last_error = $3, updated_at = now()
     WHERE id = $1 AND user_id = $2`,
    [sourceId, userId, error],
  );
}

export async function createRun(input: {
  userId: string;
  sourceId: string | null;
}): Promise<DiscoveryRunRecord> {
  const id = randomUUID();
  const { rows } = await query<Row>(
    `INSERT INTO job_discovery_runs (id, user_id, source_id) VALUES ($1,$2,$3) RETURNING *`,
    [id, input.userId, input.sourceId],
  );
  return toRun(rows[0]);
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
  await query(
    `UPDATE job_discovery_runs SET status = $3, jobs_found = $4, jobs_new = $5,
       jobs_updated = $6, warnings = $7::jsonb, completed_at = now()
     WHERE id = $1 AND user_id = $2`,
    [
      runId,
      userId,
      input.status,
      input.jobsFound,
      input.jobsNew,
      input.jobsUpdated,
      JSON.stringify(input.warnings),
    ],
  );
}

export async function listRuns(
  userId: string,
  limit = 20,
): Promise<DiscoveryRunRecord[]> {
  const { rows } = await query<Row>(
    `SELECT * FROM job_discovery_runs WHERE user_id = $1 ORDER BY started_at DESC LIMIT $2`,
    [userId, limit],
  );
  return rows.map(toRun);
}

export async function upsertJobs(
  userId: string,
  sourceId: string,
  jobs: NormalisedJob[],
): Promise<{ newCount: number; updatedCount: number }> {
  let newCount = 0;
  let updatedCount = 0;

  await transaction(async (client) => {
    for (const job of jobs) {
      const dedupeKey = makeJobDedupeKey(
        job.sourceIdentifier,
        job.applicationUrl,
        sourceId,
      );
      const { rows } = await client.query<Row>(
        `INSERT INTO jobs (
           id, user_id, source_id, source_identifier, dedupe_key, title, employer, description,
           responsibilities, required_skills, preferred_skills, location, remote_status,
           salary_min, salary_max, salary_currency, salary_period, salary_text,
           employment_type, experience_level, experience_years, industry, posted_at,
           application_deadline, application_url, source_metadata, status, last_checked_at
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11::jsonb,$12,$13,$14,$15,$16,$17,$18,
           $19,$20,$21,$22,$23,$24,$25,$26::jsonb,'active',now()
         )
         ON CONFLICT (user_id, dedupe_key) DO UPDATE SET
           title = EXCLUDED.title, employer = EXCLUDED.employer,
           description = EXCLUDED.description, responsibilities = EXCLUDED.responsibilities,
           required_skills = EXCLUDED.required_skills, preferred_skills = EXCLUDED.preferred_skills,
           location = EXCLUDED.location, remote_status = EXCLUDED.remote_status,
           salary_min = EXCLUDED.salary_min, salary_max = EXCLUDED.salary_max,
           salary_currency = EXCLUDED.salary_currency, salary_period = EXCLUDED.salary_period,
           salary_text = EXCLUDED.salary_text, employment_type = EXCLUDED.employment_type,
           experience_level = EXCLUDED.experience_level, experience_years = EXCLUDED.experience_years,
           industry = EXCLUDED.industry, posted_at = EXCLUDED.posted_at,
           application_deadline = EXCLUDED.application_deadline,
           application_url = EXCLUDED.application_url, source_metadata = EXCLUDED.source_metadata,
           status = 'active', last_checked_at = now(), updated_at = now()
         RETURNING (xmax = 0) AS inserted`,
        [
          randomUUID(),
          userId,
          sourceId,
          job.sourceIdentifier,
          dedupeKey,
          job.title,
          job.employer,
          job.description,
          JSON.stringify(job.responsibilities),
          JSON.stringify(job.requiredSkills),
          JSON.stringify(job.preferredSkills),
          job.location,
          job.remoteStatus,
          job.salaryMin,
          job.salaryMax,
          job.salaryCurrency,
          job.salaryPeriod,
          job.salaryText,
          job.employmentType,
          job.experienceLevel,
          job.experienceYears,
          job.industry,
          job.postedAt,
          job.applicationDeadline,
          job.applicationUrl,
          JSON.stringify(job.sourceMetadata),
        ],
      );
      if (rows[0]?.inserted) newCount += 1;
      else updatedCount += 1;
    }
  });

  return { newCount, updatedCount };
}

export async function listJobs(
  userId: string,
  filters: JobSearchFilters,
): Promise<{ jobs: JobRecord[]; total: number }> {
  const conditions: string[] = [];
  const values: unknown[] = [];

  function param(value: unknown): string {
    values.push(value);
    return `$${values.length}`;
  }

  conditions.push(`user_id = ${param(userId)}`);
  conditions.push(`status = ${param(filters.status)}`);
  if (filters.keywords) {
    const pattern = param(`%${filters.keywords}%`);
    conditions.push(
      `(title ILIKE ${pattern} OR employer ILIKE ${pattern} OR description ILIKE ${pattern})`,
    );
  }
  if (filters.title) conditions.push(`title ILIKE ${param(`%${filters.title}%`)}`);
  if (filters.employer)
    conditions.push(`employer ILIKE ${param(`%${filters.employer}%`)}`);
  if (filters.location)
    conditions.push(`location ILIKE ${param(`%${filters.location}%`)}`);
  if (filters.remoteStatus)
    conditions.push(`remote_status = ${param(filters.remoteStatus)}`);
  if (filters.employmentType)
    conditions.push(`employment_type = ${param(filters.employmentType)}`);
  if (filters.minSalary !== undefined)
    conditions.push(`salary_max >= ${param(filters.minSalary)}`);
  if (filters.postedAfter) conditions.push(`posted_at >= ${param(filters.postedAfter)}`);

  const where = conditions.join(" AND ");

  const [rows, count] = await Promise.all([
    query<Row>(
      `SELECT * FROM jobs WHERE ${where} ORDER BY posted_at DESC NULLS LAST, created_at DESC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, filters.limit, filters.offset],
    ),
    query<Row>(`SELECT count(*)::int AS total FROM jobs WHERE ${where}`, values),
  ]);

  return {
    jobs: rows.rows.map(toJob),
    total: Number(count.rows[0]?.total ?? 0),
  };
}

export async function getJob(userId: string, jobId: string): Promise<JobRecord> {
  const { rows } = await query<Row>(`SELECT * FROM jobs WHERE id = $1 AND user_id = $2`, [
    jobId,
    userId,
  ]);
  if (!rows[0]) throw new AppError("NOT_FOUND", "Job not found.");
  return toJob(rows[0]);
}

export async function updateJobStatus(
  userId: string,
  jobId: string,
  status: JobStatus,
  reason?: string,
): Promise<JobRecord> {
  const { rows } = await query<Row>(
    `UPDATE jobs SET status = $3,
       source_metadata = source_metadata || $4::jsonb, last_checked_at = now(), updated_at = now()
     WHERE id = $1 AND user_id = $2 RETURNING *`,
    [jobId, userId, status, JSON.stringify({ statusReason: reason ?? null })],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", "Job not found.");
  return toJob(rows[0]);
}

export async function listActiveJobsForSource(
  userId: string,
  sourceId: string,
  limit: number,
): Promise<JobRecord[]> {
  const { rows } = await query<Row>(
    `SELECT * FROM jobs WHERE user_id = $1 AND source_id = $2 AND status = 'active'
     ORDER BY last_checked_at ASC NULLS FIRST, created_at ASC LIMIT $3`,
    [userId, sourceId, limit],
  );
  return rows.map(toJob);
}
