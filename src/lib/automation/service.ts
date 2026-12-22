import "server-only";

import { randomUUID } from "node:crypto";
import { getServerEnv } from "@/env";
import { createAutomationAdapters } from "@/lib/automation/adapters";
import { nextRunAt } from "@/lib/automation/schedule";
import {
  automationTaskOrder,
  canRetryTask,
  runIdempotencyKey,
  runStatusFromTasks,
  scheduleLockKey,
  shouldDeadLetter,
  stageIdempotencyKey,
} from "@/lib/automation/state-machine";
import type { AutomationTaskStatus } from "@/lib/automation/state-machine";
import type {
  AutomationPipelineInput,
  AutomationRunView,
  ScheduleView,
} from "@/lib/automation/types";
import { executeAutomationStage } from "@/lib/automation/workers";
import {
  claimTasks,
  createRunWithTasks,
  createSavedSearch,
  createSchedule,
  deleteSchedule,
  finishRun,
  finishTask,
  getAutomationPreferences,
  getRun,
  getSavedSearch,
  getSchedule,
  listAutomationEvents,
  listDueSchedules,
  listRuns,
  listSchedules,
  listTasks,
  logAutomationEvent,
  releaseStaleLocks,
  setScheduleNextRunAt,
  setSchedulePaused,
  startRun,
  updateAutomationPreferences,
  updateSchedule,
  updateScheduleAfterRun,
} from "@/lib/db/repositories/automation";
import { AppError } from "@/lib/errors";
import type {
  AutomationPreferencesInput,
  CreateScheduleInput,
  DispatchInput,
  UpdateScheduleInput,
} from "@/lib/validation/automation";

type ErrorInfo = { code: string; message: string };

function errorInfo(error: unknown): ErrorInfo {
  if (error instanceof AppError) return { code: error.code, message: error.message };
  return { code: "UPSTREAM_ERROR", message: "Automation stage failed." };
}

async function buildPipelineInput(
  userId: string,
  runId: string,
  schedule: ScheduleView,
): Promise<AutomationPipelineInput> {
  const [savedSearch, preferences] = await Promise.all([
    getSavedSearch(userId, schedule.savedSearchId),
    getAutomationPreferences(userId),
  ]);
  const env = getServerEnv();
  return {
    userId,
    runId,
    scheduleId: schedule.id,
    filters: savedSearch.filters,
    sourceIds: savedSearch.sourceIds,
    matchThreshold: schedule.matchThreshold,
    maxJobs: Math.min(preferences.maxJobsPerRun, env.AUTOMATION_MAX_JOBS_PER_RUN),
    maxDrafts: Math.min(preferences.maxDraftsPerRun, env.AUTOMATION_MAX_DRAFTS_PER_RUN),
    autoPrepare: schedule.autoPrepare,
    submissionMode: schedule.submissionMode,
  };
}

export async function createAutomationSchedule(
  userId: string,
  input: CreateScheduleInput,
): Promise<ScheduleView> {
  let savedSearchId = input.savedSearchId;
  if (!savedSearchId) {
    if (!input.savedSearch) {
      throw new AppError("VALIDATION_ERROR", "A saved search is required.");
    }
    savedSearchId = (await createSavedSearch(userId, input.savedSearch)).id;
  }
  await getSavedSearch(userId, savedSearchId);

  const timing = {
    cadence: input.cadence,
    timeOfDay: input.timeOfDay,
    dayOfWeek: input.dayOfWeek ?? null,
    dayOfMonth: input.dayOfMonth ?? null,
    timezone: input.timezone,
  };
  return createSchedule({
    userId,
    savedSearchId,
    name: input.name,
    cadence: input.cadence,
    timeOfDay: input.timeOfDay,
    dayOfWeek: input.dayOfWeek ?? null,
    dayOfMonth: input.dayOfMonth ?? null,
    timezone: input.timezone,
    matchThreshold: input.matchThreshold,
    autoPrepare: input.autoPrepare,
    submissionMode: input.submissionMode,
    nextRunAt: nextRunAt(timing),
  });
}

export async function updateAutomationSchedule(
  userId: string,
  scheduleId: string,
  input: UpdateScheduleInput,
): Promise<ScheduleView> {
  const current = await getSchedule(userId, scheduleId);
  await updateSchedule(userId, scheduleId, input);
  const updated = await getSchedule(userId, scheduleId);
  const timingChanged =
    input.cadence !== undefined ||
    input.timeOfDay !== undefined ||
    input.dayOfWeek !== undefined ||
    input.dayOfMonth !== undefined ||
    input.timezone !== undefined;
  if (!timingChanged || updated.paused) return updated;
  if (
    current.cadence === updated.cadence &&
    current.timeOfDay === updated.timeOfDay &&
    current.dayOfWeek === updated.dayOfWeek &&
    current.dayOfMonth === updated.dayOfMonth &&
    current.timezone === updated.timezone
  ) {
    return updated;
  }
  return setScheduleNextRunAt(
    userId,
    scheduleId,
    nextRunAt(
      {
        cadence: updated.cadence,
        timeOfDay: updated.timeOfDay,
        dayOfWeek: updated.dayOfWeek,
        dayOfMonth: updated.dayOfMonth,
        timezone: updated.timezone,
      },
      new Date(),
    ),
  );
}

export async function pauseAutomationSchedule(userId: string, scheduleId: string) {
  return setSchedulePaused(userId, scheduleId, true);
}

export async function resumeAutomationSchedule(userId: string, scheduleId: string) {
  const schedule = await setSchedulePaused(userId, scheduleId, false);
  if (schedule.nextRunAt.getTime() <= Date.now()) {
    return setScheduleNextRunAt(userId, scheduleId, nextRunAt(schedule, new Date()));
  }
  return schedule;
}

export async function deleteAutomationSchedule(
  userId: string,
  scheduleId: string,
): Promise<void> {
  await deleteSchedule(userId, scheduleId);
}

export async function createAutomationRun(
  userId: string,
  scheduleId: string,
  triggerType: "manual" | "schedule" | "dispatcher" = "schedule",
  scheduledFor: Date = new Date(),
): Promise<{ run: AutomationRunView; created: boolean }> {
  const schedule = await getSchedule(userId, scheduleId);
  if (schedule.paused && triggerType !== "manual") {
    throw new AppError("PRECONDITION_FAILED", "Schedule is paused.");
  }
  const runId = randomUUID();
  const pipeline = await buildPipelineInput(userId, runId, schedule);
  const maxAttempts = getServerEnv().AUTOMATION_TASK_MAX_ATTEMPTS;
  const tasks = automationTaskOrder.map((taskType) => ({
    taskType,
    idempotencyKey: stageIdempotencyKey(runId, taskType),
    payload: pipeline as unknown as Record<string, unknown>,
    maxAttempts,
  }));
  return createRunWithTasks({
    id: runId,
    userId,
    scheduleId,
    triggerType,
    idempotencyKey: runIdempotencyKey({
      userId,
      scheduleId,
      triggerType,
      scheduledFor: scheduledFor.toISOString(),
    }),
    scheduledFor,
    tasks,
  });
}

function asNumberRecord(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object") return {};
  const result: Record<string, number> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "number" && Number.isFinite(item)) result[key] = item;
  }
  return result;
}

async function finalizeRun(userId: string, runId: string): Promise<void> {
  const run = await getRun(userId, runId);
  if (run.status !== "running") return;
  const tasks = await listTasks(userId, { runId, limit: 200 });
  if (tasks.some((task) => task.status === "queued" || task.status === "running")) return;

  const stats: Record<string, number> = {};
  const warnings: string[] = [];
  for (const task of tasks) {
    for (const [key, value] of Object.entries(asNumberRecord(task.result.stats))) {
      stats[key] = (stats[key] ?? 0) + value;
    }
    if (Array.isArray(task.result.warnings)) {
      warnings.push(
        ...task.result.warnings.filter(
          (item): item is string => typeof item === "string",
        ),
      );
    }
  }
  const status = runStatusFromTasks(
    tasks.map((task) => task.status as AutomationTaskStatus),
  );
  await finishRun({
    runId,
    status,
    stats: { ...stats, warnings: warnings.length },
    errorCode:
      status === "failed" || status === "dead_letter" ? "AUTOMATION_TASK_FAILURE" : null,
    errorMessage: warnings.slice(0, 3).join(" ") || null,
  });
  await logAutomationEvent({
    userId,
    runId,
    eventType: "automation.run_finished",
    metadata: { status, stats },
  });
}

export type AutomationDispatchSummary = {
  enabled: boolean;
  dueSchedules: number;
  runsCreated: number;
  tasksProcessed: number;
  tasksSucceeded: number;
  tasksRetried: number;
  tasksDeadLettered: number;
  runsFinished: number;
};

/** Processes queued tasks. Safe to call repeatedly; claims use DB locks and skip locked rows. */
export async function processPendingTasks(
  input: { maxTasks?: number } = {},
): Promise<AutomationDispatchSummary> {
  const env = getServerEnv();
  await releaseStaleLocks(env.AUTOMATION_LOCK_TTL_MS);
  const owner = randomUUID();
  const tasks = await claimTasks({
    limit: Math.min(input.maxTasks ?? env.AUTOMATION_MAX_TASKS_PER_DISPATCH, 200),
    owner,
    lockTtlMs: env.AUTOMATION_LOCK_TTL_MS,
  });
  const summary: AutomationDispatchSummary = {
    enabled: true,
    dueSchedules: 0,
    runsCreated: 0,
    tasksProcessed: tasks.length,
    tasksSucceeded: 0,
    tasksRetried: 0,
    tasksDeadLettered: 0,
    runsFinished: 0,
  };
  const touchedRuns = new Map<string, string>();

  for (const task of tasks) {
    touchedRuns.set(task.runId, task.userId);
    await startRun(task.runId);
    const run = await getRun(task.userId, task.runId);
    const schedule = run.scheduleId
      ? await getSchedule(task.userId, run.scheduleId)
      : null;
    const pipeline = schedule
      ? await buildPipelineInput(task.userId, task.runId, schedule)
      : ((task.payload ?? {}) as unknown as AutomationPipelineInput);

    try {
      const output = await executeAutomationStage(
        pipeline,
        task.taskType,
        createAutomationAdapters(task.userId),
      );
      await finishTask({
        taskId: task.id,
        userId: task.userId,
        status: "succeeded",
        result: { ...output.result, stats: output.stats, warnings: output.warnings },
      });
      await logAutomationEvent({
        userId: task.userId,
        runId: task.runId,
        taskId: task.id,
        eventType: `automation.task.${task.taskType}`,
        metadata: { stats: output.stats },
      });
      summary.tasksSucceeded += 1;
    } catch (error) {
      const info = errorInfo(error);
      const deadLetter = shouldDeadLetter({
        status: "failed",
        attemptCount: task.attemptCount,
        maxAttempts: task.maxAttempts,
        errorCode: info.code,
      });
      const retryable = canRetryTask({
        status: "failed",
        attemptCount: task.attemptCount,
        maxAttempts: task.maxAttempts,
        errorCode: info.code,
      });
      const delayMs = retryable
        ? Math.min(
            env.AUTOMATION_RETRY_MAX_MS,
            env.AUTOMATION_RETRY_BASE_MS * 2 ** Math.max(0, task.attemptCount - 1),
          )
        : null;
      await finishTask({
        taskId: task.id,
        userId: task.userId,
        status: deadLetter ? "dead_letter" : retryable ? "queued" : "failed",
        result: { stats: {}, warnings: [info.message] },
        errorCode: info.code,
        errorMessage: info.message,
        availableAt: delayMs ? new Date(Date.now() + delayMs) : null,
      });
      await logAutomationEvent({
        userId: task.userId,
        runId: task.runId,
        taskId: task.id,
        eventType: deadLetter ? "automation.task.dead_letter" : "automation.task.failed",
        metadata: { code: info.code, attempt: task.attemptCount },
      });
      if (deadLetter) summary.tasksDeadLettered += 1;
      else if (retryable) summary.tasksRetried += 1;
    }
  }

  for (const [runId, userId] of touchedRuns) {
    await finalizeRun(userId, runId);
    summary.runsFinished += 1;
  }
  return summary;
}

/** Called by Cloud Scheduler via the authenticated dispatcher endpoint. */
export async function dispatchAutomation(
  input: DispatchInput = {},
): Promise<AutomationDispatchSummary> {
  const env = getServerEnv();
  if (env.AUTOMATION_ENABLED !== "true") {
    return {
      enabled: false,
      dueSchedules: 0,
      runsCreated: 0,
      tasksProcessed: 0,
      tasksSucceeded: 0,
      tasksRetried: 0,
      tasksDeadLettered: 0,
      runsFinished: 0,
    };
  }

  const due = await listDueSchedules(
    Math.min(input.maxRuns ?? env.AUTOMATION_MAX_RUNS_PER_DISPATCH, 50),
  );
  let runsCreated = 0;
  for (const schedule of due) {
    let error: string | null = null;
    try {
      const result = await createAutomationRun(
        schedule.userId,
        schedule.id,
        "schedule",
        schedule.nextRunAt,
      );
      if (result.created) runsCreated += 1;
    } catch (caught) {
      error = errorInfo(caught).message;
    }
    await updateScheduleAfterRun(schedule.id, nextRunAt(schedule, new Date()), error);
  }

  const summary = await processPendingTasks({ maxTasks: input.maxTasks });
  return { ...summary, dueSchedules: due.length, runsCreated };
}

export async function runScheduleNow(
  userId: string,
  scheduleId: string,
  scheduledFor: Date = new Date(),
): Promise<{
  run: AutomationRunView;
  created: boolean;
  processed: AutomationDispatchSummary;
}> {
  const result = await createAutomationRun(userId, scheduleId, "manual", scheduledFor);
  const processed = await processPendingTasks({ maxTasks: 200 });
  return { ...result, processed };
}

export async function updateAutomationSettings(
  userId: string,
  input: AutomationPreferencesInput,
): Promise<AutomationPreferencesInput> {
  return updateAutomationPreferences(userId, input);
}

export async function getAutomationDashboard(userId: string) {
  const [preferences, schedules, runs, tasks, events] = await Promise.all([
    getAutomationPreferences(userId),
    listSchedules(userId),
    listRuns(userId, { limit: 50 }),
    listTasks(userId, { limit: 100 }),
    listAutomationEvents(userId, 100),
  ]);
  return { preferences, schedules, runs, tasks, events };
}

export { currentUserId } from "@/lib/documents/service";
export { scheduleLockKey };
