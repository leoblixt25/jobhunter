import "server-only";

import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import type { JobMatchResult, MatchCheck } from "@/lib/matching/types";
import { toJob, type JobRecord } from "./jobs";

type Row = Record<string, unknown>;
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
  if (!row.m_id) throw new AppError("NOT_FOUND", "Match not found.");
  const score = Number(row.overall_score ?? row.m_overall_score);
  return {
    id: String(row.m_id),
    userId: String(row.user_id),
    jobId: String(row.job_id),
    overallScore: score,
    skillScore: Number(row.m_skill_score),
    experienceScore: Number(row.m_experience_score),
    locationScore: Number(row.m_location_score),
    salaryScore: Number(row.m_salary_score),
    verdict: String(row.m_verdict) as JobMatchResult["verdict"],
    factorScores: asFactorScores(row.m_factor_scores),
    strongAreas: asChecks(row.m_strong_areas),
    missingQualifications: asChecks(row.m_missing_qualifications),
    concerns: asChecks(row.m_concerns),
    reasons: asChecks(row.m_reasons),
    mandatoryChecks: asChecks(row.m_mandatory_checks),
    preferredChecks: asChecks(row.m_preferred_checks),
    model: "deterministic-v1",
    createdAt: new Date(String(row.m_created_at ?? new Date())),
    updatedAt: new Date(String(row.m_updated_at ?? new Date())),
  };
}

export async function saveMatch(
  userId: string,
  jobId: string,
  result: JobMatchResult,
): Promise<MatchRecord> {
  const id = randomUUID();
  const { rows } = await query<Row>(
    `INSERT INTO job_matches (
       id, user_id, job_id, overall_score, skill_score, experience_score,
       location_score, salary_score, verdict, factor_scores, strong_areas,
       missing_qualifications, concerns, reasons, mandatory_checks, preferred_checks, model
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12::jsonb,$13::jsonb,
       $14::jsonb,$15::jsonb,$16::jsonb,$17
     )
     ON CONFLICT (user_id, job_id) DO UPDATE SET
       overall_score = EXCLUDED.overall_score, skill_score = EXCLUDED.skill_score,
       experience_score = EXCLUDED.experience_score, location_score = EXCLUDED.location_score,
       salary_score = EXCLUDED.salary_score, verdict = EXCLUDED.verdict,
       factor_scores = EXCLUDED.factor_scores, strong_areas = EXCLUDED.strong_areas,
       missing_qualifications = EXCLUDED.missing_qualifications, concerns = EXCLUDED.concerns,
       reasons = EXCLUDED.reasons, mandatory_checks = EXCLUDED.mandatory_checks,
       preferred_checks = EXCLUDED.preferred_checks, model = EXCLUDED.model,
       updated_at = now()
     RETURNING id, user_id, job_id, overall_score, skill_score, experience_score,
       location_score, salary_score, verdict, factor_scores, strong_areas,
       missing_qualifications, concerns, reasons, mandatory_checks, preferred_checks,
       model, created_at, updated_at`,
    [
      id,
      userId,
      jobId,
      result.overallScore,
      result.skillScore,
      result.experienceScore,
      result.locationScore,
      result.salaryScore,
      result.verdict,
      JSON.stringify(result.factorScores),
      JSON.stringify(result.strongAreas),
      JSON.stringify(result.missingQualifications),
      JSON.stringify(result.concerns),
      JSON.stringify(result.reasons),
      JSON.stringify(result.mandatoryChecks),
      JSON.stringify(result.preferredChecks),
      result.model,
    ],
  );
  return mapSavedMatch(rows[0]);
}

function mapSavedMatch(row: Row): MatchRecord {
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
    createdAt: new Date(String(row.created_at)),
    updatedAt: new Date(String(row.updated_at)),
  };
}

const DASHBOARD_FROM = `FROM jobs j
  LEFT JOIN LATERAL (
    SELECT * FROM job_matches m0
    WHERE m0.user_id = j.user_id AND m0.job_id = j.id
    ORDER BY m0.updated_at DESC LIMIT 1
  ) m ON true
  LEFT JOIN job_user_states s ON s.user_id = j.user_id AND s.job_id = j.id`;

function dashboardCondition(view: MatchView): string {
  switch (view) {
    case "recommended":
      return "AND m.overall_score >= $3";
    case "saved":
      return "AND s.state = 'saved'";
    case "rejected":
      return "AND s.state = 'rejected'";
    default:
      return "AND (s.state IS NULL OR s.state = 'new')";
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
  const condition = dashboardCondition(view);
  const where = `WHERE j.user_id = $1 AND j.status = 'active' ${condition}`;

  const [rows, count] = await Promise.all([
    query<Row>(
      `SELECT j.*, m.id AS m_id, m.overall_score AS m_overall_score,
              m.skill_score AS m_skill_score, m.experience_score AS m_experience_score,
              m.location_score AS m_location_score, m.salary_score AS m_salary_score,
              m.verdict AS m_verdict, m.factor_scores AS m_factor_scores,
              m.strong_areas AS m_strong_areas, m.missing_qualifications AS m_missing_qualifications,
              m.concerns AS m_concerns, m.reasons AS m_reasons,
              m.mandatory_checks AS m_mandatory_checks, m.preferred_checks AS m_preferred_checks,
              m.created_at AS m_created_at, m.updated_at AS m_updated_at,
              s.state AS user_state, s.notes AS state_notes
       ${DASHBOARD_FROM} ${where}
       ORDER BY coalesce(m.overall_score, 0) DESC, j.posted_at DESC NULLS LAST, j.created_at DESC
       LIMIT $4 OFFSET $5`,
      [userId, view, minScore, limit, offset],
    ),
    query<Row>(`SELECT count(*)::int AS total ${DASHBOARD_FROM} ${where}`, [
      userId,
      view,
      minScore,
    ]),
  ]);

  return {
    items: rows.rows.map((row) => ({
      job: toJob(row),
      match: row.m_id ? toMatch(row) : null,
      state: (row.user_state as JobUserState | null) ?? null,
      stateNotes: typeof row.state_notes === "string" ? row.state_notes : null,
    })),
    total: Number(count.rows[0]?.total ?? 0),
  };
}

export async function getLatestMatch(
  userId: string,
  jobId: string,
): Promise<MatchRecord | null> {
  const { rows } = await query<Row>(
    `SELECT id, user_id, job_id, overall_score, skill_score, experience_score,
            location_score, salary_score, verdict, factor_scores, strong_areas,
            missing_qualifications, concerns, reasons, mandatory_checks, preferred_checks,
            model, created_at, updated_at
     FROM job_matches WHERE user_id = $1 AND job_id = $2
     ORDER BY updated_at DESC LIMIT 1`,
    [userId, jobId],
  );
  return rows[0] ? mapSavedMatch(rows[0]) : null;
}

export async function setJobUserState(
  userId: string,
  jobId: string,
  state: JobUserState,
  notes?: string,
): Promise<JobUserState> {
  const { rows } = await query<Row>(
    `INSERT INTO job_user_states (user_id, job_id, state, notes)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, job_id) DO UPDATE SET
       state = EXCLUDED.state,
       notes = EXCLUDED.notes,
       updated_at = now()
     RETURNING state`,
    [userId, jobId, state, notes?.trim() || null],
  );
  if (!rows[0]) throw new AppError("INTERNAL_ERROR", "Could not save job state.");
  return String(rows[0].state) as JobUserState;
}
