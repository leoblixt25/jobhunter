import "server-only";

import { deterministicId, getRow, listRows, saveRow, type Row } from "@/lib/db/firestore";
import { AppError } from "@/lib/errors";
import type { JobMatchResult, MatchCheck } from "@/lib/matching/types";
import { toJob, type JobRecord } from "./jobs";

export type JobUserState = "new" | "saved" | "rejected";
export type MatchView = "recommended" | "new" | "saved" | "rejected";

export type MatchRecord = JobMatchResult & {
  id: string;
  userId: string;
  jobId: string;
  createdAt: Date;
  updatedAt: Date;
};

export type DashboardItem = {
  job: JobRecord;
  match: MatchRecord | null;
  state: JobUserState | null;
  stateNotes: string | null;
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

function asDate(value: unknown): Date {
  return value ? new Date(String(value)) : new Date();
}

function asChecks(value: unknown): MatchCheck[] {
  return asJson<MatchCheck[]>(value, []);
}

function asFactorScores(value: unknown): JobMatchResult["factorScores"] {
  return asJson<JobMatchResult["factorScores"]>(value, {
    skills: 0,
    experience: 0,
    responsibilities: 0,
    industry: 0,
    seniority: 0,
    location: 0,
    remote: 0,
    salary: 0,
    languages: 0,
    workAuthorization: 0,
  });
}

function toMatch(row: Row): MatchRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    jobId: String(row.job_id),
    overallScore: Number(row.overall_score),
    skillScore: Number(row.skill_score),
    experienceScore: Number(row.experience_score),
    locationScore: Number(row.location_score),
    salaryScore: Number(row.salary_score),
    verdict: String(row.verdict) as JobMatchResult["verdict"],
    factorScores: asFactorScores(row.factor_scores),
    strongAreas: asChecks(row.strong_areas),
    missingQualifications: asChecks(row.missing_qualifications),
    concerns: asChecks(row.concerns),
    reasons: asChecks(row.reasons),
    mandatoryChecks: asChecks(row.mandatory_checks),
    preferredChecks: asChecks(row.preferred_checks),
    model: "deterministic-v1",
    createdAt: asDate(row.created_at),
    updatedAt: asDate(row.updated_at),
  };
}

export async function saveMatch(
  userId: string,
  jobId: string,
  result: JobMatchResult,
): Promise<MatchRecord> {
  // Deterministic ID enforces UNIQUE (user_id, job_id) from the SQL schema.
  const id = deterministicId(userId, jobId);
  const existing = await getRow(userId, "jobMatches", id);
  const row = await saveRow(userId, "jobMatches", id, {
    ...(existing ?? {}),
    user_id: userId,
    job_id: jobId,
    overall_score: result.overallScore,
    skill_score: result.skillScore,
    experience_score: result.experienceScore,
    location_score: result.locationScore,
    salary_score: result.salaryScore,
    verdict: result.verdict,
    factor_scores: result.factorScores,
    strong_areas: result.strongAreas,
    missing_qualifications: result.missingQualifications,
    concerns: result.concerns,
    reasons: result.reasons,
    mandatory_checks: result.mandatoryChecks,
    preferred_checks: result.preferredChecks,
    model: result.model,
  });
  return toMatch(row);
}

function dashboardCondition(
  view: MatchView,
  match: MatchRecord | null,
  state: JobUserState | null,
  minScore: number,
): boolean {
  switch (view) {
    case "recommended":
      return (match?.overallScore ?? -Infinity) >= minScore;
    case "saved":
      return state === "saved";
    case "rejected":
      return state === "rejected";
    default:
      return state === null || state === "new";
  }
}

export async function listDashboard(
  userId: string,
  view: MatchView,
  options: { minScore?: number; limit?: number; offset?: number } = {},
): Promise<{ items: DashboardItem[]; total: number }> {
  const minScore = options.minScore ?? 65;
  const limit = options.limit ?? 20;
  const offset = options.offset ?? 0;

  const [jobRows, matchRows, stateRows] = await Promise.all([
    listRows(userId, "jobs", { where: { status: "active" } }),
    listRows(userId, "jobMatches"),
    listRows(userId, "jobUserStates"),
  ]);

  const matchesByJobId = new Map<string, MatchRecord>();
  for (const row of matchRows) {
    if (asString(row.user_id) !== userId) continue;
    const match = toMatch(row);
    // Preserve "latest match per job" semantics (LATERAL ORDER BY updated_at DESC LIMIT 1).
    const existing = matchesByJobId.get(match.jobId);
    if (!existing || match.updatedAt.getTime() > existing.updatedAt.getTime()) {
      matchesByJobId.set(match.jobId, match);
    }
  }

  const statesByJobId = new Map<string, { state: JobUserState; notes: string | null }>();
  for (const row of stateRows) {
    if (asString(row.user_id) !== userId) continue;
    const jobId = asString(row.job_id);
    if (!jobId) continue;
    statesByJobId.set(jobId, {
      state: String(row.state) as JobUserState,
      notes: typeof row.notes === "string" ? row.notes : null,
    });
  }

  const items: DashboardItem[] = [];
  for (const row of jobRows) {
    if (asString(row.user_id) !== userId) continue;
    const job = toJob(row);
    const match = matchesByJobId.get(job.id) ?? null;
    const stateEntry = statesByJobId.get(job.id) ?? null;
    const state = stateEntry?.state ?? null;
    if (!dashboardCondition(view, match, state, minScore)) continue;
    items.push({
      job,
      match,
      state,
      stateNotes: stateEntry?.notes ?? null,
    });
  }

  items.sort((a, b) => {
    const scoreA = a.match?.overallScore ?? 0;
    const scoreB = b.match?.overallScore ?? 0;
    if (scoreA !== scoreB) return scoreB - scoreA;
    const postedA = a.job.postedAt;
    const postedB = b.job.postedAt;
    if (postedA !== postedB) {
      if (postedA === null) return 1;
      if (postedB === null) return -1;
      return postedB.localeCompare(postedA);
    }
    return b.job.createdAt.getTime() - a.job.createdAt.getTime();
  });

  return {
    items: items.slice(offset, offset + limit),
    total: items.length,
  };
}

export async function getLatestMatch(
  userId: string,
  jobId: string,
): Promise<MatchRecord | null> {
  // Deterministic ID mirrors UNIQUE (user_id, job_id); at most one match exists.
  const id = deterministicId(userId, jobId);
  const row = await getRow(userId, "jobMatches", id);
  if (!row || asString(row.user_id) !== userId) return null;
  return toMatch(row);
}

export async function setJobUserState(
  userId: string,
  jobId: string,
  state: JobUserState,
  notes?: string,
): Promise<JobUserState> {
  // Deterministic ID enforces PRIMARY KEY (user_id, job_id).
  const id = deterministicId(userId, jobId);
  const existing = await getRow(userId, "jobUserStates", id);
  const row = await saveRow(userId, "jobUserStates", id, {
    ...(existing ?? {}),
    user_id: userId,
    job_id: jobId,
    state,
    notes: notes?.trim() || null,
  });
  if (!row) throw new AppError("INTERNAL_ERROR", "Could not save job state.");
  return String(row.state) as JobUserState;
}
