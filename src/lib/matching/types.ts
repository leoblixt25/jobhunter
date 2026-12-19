import type { NormalisedJob } from "@/lib/jobs/types";
import type { JobPreferencesInput, MatchConfigInput } from "@/lib/validation/profile";

export type MatchFactor =
  | "skills"
  | "experience"
  | "responsibilities"
  | "industry"
  | "seniority"
  | "location"
  | "remote"
  | "salary"
  | "languages"
  | "workAuthorization";

export type CheckImportance = "mandatory" | "preferred";
export type CheckStatus = "matched" | "partial" | "missing" | "unknown";

export type MatchCheck = {
  factor: MatchFactor;
  importance: CheckImportance;
  status: CheckStatus;
  reason: string;
  evidence: string[];
};

export type MatchVerdict = "strong" | "moderate" | "weak";

/** Only verified or explicitly user-entered fields are accepted. */
export type MatchCandidate = {
  skills: Array<{ name: string; level?: string }>;
  languages: Array<{ name: string; code?: string; proficiency: string }>;
  workExperience: Array<{
    title: string;
    startDate?: string;
    endDate?: string;
    isCurrent?: boolean;
    description?: string;
    achievements?: string[];
  }>;
  summary?: string;
  locationText?: string;
  countryCode?: string;
  workAuthorization?: {
    status: string;
    needsSponsorship: boolean;
    countryCode?: string;
  };
  verifiedFacts: Array<{ category: string; description: string }>;
};

export type JobMatchResult = {
  overallScore: number;
  skillScore: number;
  experienceScore: number;
  locationScore: number;
  salaryScore: number;
  verdict: MatchVerdict;
  factorScores: Record<MatchFactor, number>;
  strongAreas: MatchCheck[];
  missingQualifications: MatchCheck[];
  concerns: MatchCheck[];
  reasons: MatchCheck[];
  mandatoryChecks: MatchCheck[];
  preferredChecks: MatchCheck[];
  model: "deterministic-v1";
};

export type ScoreJobInput = {
  job: NormalisedJob;
  candidate: MatchCandidate;
  preferences: JobPreferencesInput;
  config?: MatchConfigInput;
};
