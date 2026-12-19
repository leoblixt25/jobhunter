import "server-only";

import { listVerifiedFacts } from "@/lib/db/repositories/documents";
import { getJob, listJobs } from "@/lib/db/repositories/jobs";
import {
  getLatestMatch,
  listDashboard,
  saveMatch,
  setJobUserState,
  type DashboardItem,
  type JobUserState,
  type MatchView,
} from "@/lib/db/repositories/matches";
import {
  ensureProfileRecords,
  getPreferences,
  getProfile,
} from "@/lib/db/repositories/profile";
import { jobSearchFiltersSchema } from "@/lib/jobs/types";
import type { ProfileRecord } from "@/lib/db/repositories/profile";
import type { CareerFactWithSource } from "@/lib/career/fact-schema";
import type { JobRecord } from "@/lib/db/repositories/jobs";
import type { MatchRecord } from "@/lib/db/repositories/matches";
import type { MatchCandidate } from "./types";
import { scoreJob } from "./score";

function toCandidate(
  profile: ProfileRecord,
  facts: CareerFactWithSource[],
): MatchCandidate {
  return {
    skills: profile.skills.map((skill) => ({ name: skill.name, level: skill.level })),
    languages: profile.languages.map((language) => ({
      name: language.name,
      code: language.code,
      proficiency: language.proficiency,
    })),
    workExperience: profile.workExperience.map((role) => ({
      title: role.title,
      startDate: role.startDate || undefined,
      endDate: role.endDate || undefined,
      isCurrent: role.isCurrent,
      description: role.description || undefined,
      achievements: role.achievements ?? [],
    })),
    summary: profile.summary || undefined,
    locationText: profile.locationText || undefined,
    countryCode: profile.countryCode || undefined,
    workAuthorization: profile.workAuthorization
      ? {
          status: profile.workAuthorization.status,
          needsSponsorship: profile.workAuthorization.needsSponsorship,
          countryCode: profile.workAuthorization.countryCode,
        }
      : undefined,
    verifiedFacts: facts.map((fact) => ({
      category: fact.category,
      description: fact.description,
    })),
  };
}

export async function scoreStoredJob(
  userId: string,
  jobId: string,
): Promise<{ job: JobRecord; match: MatchRecord }> {
  await ensureProfileRecords(userId);
  const [job, profile, preferences, facts] = await Promise.all([
    getJob(userId, jobId),
    getProfile(userId),
    getPreferences(userId),
    listVerifiedFacts(userId),
  ]);

  const result = scoreJob({
    job,
    candidate: toCandidate(profile, facts),
    preferences,
    config: preferences.matching,
  });
  const match = await saveMatch(userId, jobId, result);
  return { job, match };
}

export async function scoreAllJobs(
  userId: string,
): Promise<{ scored: number; matches: MatchRecord[] }> {
  await ensureProfileRecords(userId);
  const [result, profile, preferences, facts] = await Promise.all([
    listJobs(userId, jobSearchFiltersSchema.parse({ limit: 100 })),
    getProfile(userId),
    getPreferences(userId),
    listVerifiedFacts(userId),
  ]);
  const candidate = toCandidate(profile, facts);
  const matches: MatchRecord[] = [];

  for (const job of result.jobs) {
    const scored = scoreJob({
      job,
      candidate,
      preferences,
      config: preferences.matching,
    });
    matches.push(await saveMatch(userId, job.id, scored));
  }

  return { scored: matches.length, matches };
}

export async function getMatchDashboard(
  userId: string,
  view: MatchView,
  options: { minScore?: number; limit?: number; offset?: number } = {},
): Promise<{ items: DashboardItem[]; total: number }> {
  return listDashboard(userId, view, options);
}

export async function markJobState(
  userId: string,
  jobId: string,
  state: JobUserState,
  notes?: string,
): Promise<JobUserState> {
  await getJob(userId, jobId);
  return setJobUserState(userId, jobId, state, notes);
}

export async function getJobMatch(
  userId: string,
  jobId: string,
): Promise<MatchRecord | null> {
  return getLatestMatch(userId, jobId);
}
