import type { AutomationTaskType } from "@/lib/validation/automation";
import type { JobSearchFilters } from "@/lib/jobs/types";

export type { AutomationTaskType };

export type DiscoveredJob = {
  jobId?: string;
  sourceId: string;
  sourceIdentifier: string;
  title: string;
  employer: string;
  description: string;
  applicationUrl: string;
  requiredSkills: string[];
  responsibilities: string[];
};

export type NormalisedAutomationJob = DiscoveredJob & {
  dedupeKey: string;
  normalised: true;
};

export type AutomationMatch = {
  jobId: string;
  score: number;
  eligible: boolean;
  reasons: string[];
};

export type AutomationPipelineInput = {
  userId: string;
  runId: string;
  scheduleId: string;
  filters: JobSearchFilters;
  sourceIds: string[];
  matchThreshold: number;
  maxJobs: number;
  maxDrafts: number;
  autoPrepare: boolean;
  submissionMode: "off" | "assisted";
};

export type AutomationPipelineResult = {
  discovered: number;
  normalised: number;
  duplicates: number;
  matched: number;
  generated: number;
  qa: number;
  eligible: number;
  prepared: number;
  submitted: number;
  jobIds: string[];
  applicationIds: string[];
  warnings: string[];
};

export type StageIdempotency = {
  runId: string;
  taskType: AutomationTaskType;
  key: string;
};

export type AutomationAdapters = {
  discovery: (
    input: AutomationPipelineInput & StageIdempotency,
  ) => Promise<DiscoveredJob[]>;
  normalisation: (
    input: StageIdempotency & { jobs: DiscoveredJob[] },
  ) => Promise<NormalisedAutomationJob[]>;
  dedupe: (
    input: StageIdempotency & { jobs: NormalisedAutomationJob[] },
  ) => Promise<{ jobs: NormalisedAutomationJob[]; duplicates: number }>;
  matching: (
    input: StageIdempotency & { job: NormalisedAutomationJob },
  ) => Promise<AutomationMatch>;
  generation: (
    input: StageIdempotency & { job: NormalisedAutomationJob; match: AutomationMatch },
  ) => Promise<{ created: boolean; reason?: string }>;
  qa: (
    input: StageIdempotency & { job: NormalisedAutomationJob },
  ) => Promise<{ answered: number; legalPending: number; reasons?: string[] }>;
  eligibility: (
    input: StageIdempotency & {
      job: NormalisedAutomationJob;
      match: AutomationMatch;
      qa: { answered: number; legalPending: number; reasons?: string[] };
    },
  ) => Promise<{ ok: boolean; reason?: string }>;
  preparation: (
    input: StageIdempotency & { job: NormalisedAutomationJob; match: AutomationMatch },
  ) => Promise<{ applicationId?: string; reason?: string }>;
  submission: (
    input: StageIdempotency & {
      job: NormalisedAutomationJob;
      applicationId: string;
      mode: "off" | "assisted";
    },
  ) => Promise<{
    status: "skipped" | "queued" | "submitted" | "needs_user_action";
    reason?: string;
  }>;
};

export type AutomationTaskView = {
  id: string;
  userId: string;
  runId: string;
  scheduleId: string | null;
  taskType: AutomationTaskType;
  status: string;
  payload: Record<string, unknown>;
  attemptCount: number;
  maxAttempts: number;
  availableAt: Date;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  result: Record<string, unknown>;
  createdAt: Date;
  completedAt: Date | null;
};

export type AutomationRunView = {
  id: string;
  scheduleId: string | null;
  triggerType: "manual" | "schedule" | "dispatcher";
  status: string;
  scheduledFor: Date | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  stats: Record<string, unknown>;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: Date;
};

export type ScheduleView = {
  id: string;
  userId: string;
  savedSearchId: string;
  savedSearchName: string;
  name: string;
  cadence: "hourly" | "daily" | "weekly" | "monthly";
  timeOfDay: string;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  timezone: string;
  paused: boolean;
  matchThreshold: number;
  autoPrepare: boolean;
  submissionMode: "off" | "assisted";
  nextRunAt: Date;
  lastRunAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
};
