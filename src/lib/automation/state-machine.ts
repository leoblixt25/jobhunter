import type { AutomationTaskType } from "@/lib/validation/automation";

export const automationTaskOrder: readonly AutomationTaskType[] = [
  "discovery",
  "normalisation",
  "dedupe",
  "matching",
  "generation",
  "qa",
  "eligibility",
  "preparation",
  "submission",
];

export type AutomationTaskStatus =
  "queued" | "running" | "succeeded" | "failed" | "dead_letter" | "skipped" | "cancelled";

export type AutomationRunStatus =
  "queued" | "running" | "succeeded" | "partial" | "failed" | "dead_letter";

const taskTransitions: Record<AutomationTaskStatus, readonly AutomationTaskStatus[]> = {
  queued: ["running", "cancelled"],
  running: ["succeeded", "failed", "dead_letter", "skipped", "cancelled"],
  succeeded: [],
  failed: ["queued", "running", "dead_letter", "cancelled"],
  dead_letter: [],
  skipped: [],
  cancelled: [],
};

const NON_RETRYABLE_CODES = new Set([
  "VALIDATION_ERROR",
  "NOT_CONFIGURED",
  "PRECONDITION_FAILED",
  "UNAUTHORIZED",
  "FORBIDDEN",
]);

export function canTransitionTask(
  from: AutomationTaskStatus,
  to: AutomationTaskStatus,
): boolean {
  return taskTransitions[from].includes(to);
}

export function isActiveTaskStatus(status: AutomationTaskStatus): boolean {
  return status === "queued" || status === "running";
}

export function isRetryableTaskFailure(errorCode: string | null | undefined): boolean {
  return Boolean(errorCode) && !NON_RETRYABLE_CODES.has(errorCode as string);
}

export function shouldDeadLetter(input: {
  status: AutomationTaskStatus;
  attemptCount: number;
  maxAttempts: number;
  errorCode: string | null;
}): boolean {
  return (
    input.status === "failed" &&
    (!isRetryableTaskFailure(input.errorCode) || input.attemptCount >= input.maxAttempts)
  );
}

export function canRetryTask(input: {
  status: AutomationTaskStatus;
  attemptCount: number;
  maxAttempts: number;
  errorCode: string | null;
}): boolean {
  return (
    input.status === "failed" &&
    input.attemptCount > 0 &&
    input.attemptCount < input.maxAttempts &&
    isRetryableTaskFailure(input.errorCode)
  );
}

export function nextTaskDelayMs(input: {
  attemptNo: number;
  baseMs: number;
  maxMs: number;
}): number {
  const exponent = Math.max(0, input.attemptNo - 1);
  return Math.min(input.maxMs, input.baseMs * 2 ** exponent);
}

export function runStatusFromTasks(
  statuses: AutomationTaskStatus[],
): AutomationRunStatus {
  if (statuses.some((status) => status === "dead_letter")) return "dead_letter";
  const failures = statuses.filter((status) => status === "failed").length;
  const successes = statuses.filter((status) => status === "succeeded").length;
  if (failures > 0) return successes > 0 ? "partial" : "failed";
  return "succeeded";
}

export function stageIdempotencyKey(runId: string, taskType: AutomationTaskType): string {
  return `automation-task:${runId}:${taskType}`;
}

export function runIdempotencyKey(input: {
  userId: string;
  scheduleId: string;
  triggerType: "manual" | "schedule" | "dispatcher";
  scheduledFor: string;
}): string {
  return `automation-run:${input.userId}:${input.scheduleId}:${input.triggerType}:${input.scheduledFor}`;
}

export function scheduleLockKey(scheduleId: string): string {
  return `automation-schedule:${scheduleId}`;
}

export function taskLockKey(taskId: string): string {
  return `automation-task-lock:${taskId}`;
}
