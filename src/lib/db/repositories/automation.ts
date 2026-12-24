import "server-only";

import {
  deterministicId,
  getRow,
  listRows,
  newId,
  nowIso,
  patchRow,
  saveRow,
  withTransaction,
  type Row,
} from "@/lib/db/firestore";
import { AppError } from "@/lib/errors";
import type { AutomationTaskStatus } from "@/lib/automation/state-machine";
import type { JobSearchFilters } from "@/lib/jobs/types";
import type {
  AutomationRunView,
  AutomationTaskView,
  ScheduleView,
} from "@/lib/automation/types";
import type {
  AutomationPreferencesInput,
  AutomationTaskType,
  SavedSearchInput,
  UpdateScheduleInput,
} from "@/lib/validation/automation";

export type SavedSearchRecord = {
  id: string;
  userId: string;
  name: string;
  filters: JobSearchFilters;
  sourceIds: string[];
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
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
  return new Date(String(value ?? Date.now()));
}

function nullableDate(value: unknown): Date | null {
  return value ? asDate(value) : null;
}

function toSavedSearch(row: Row): SavedSearchRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    name: String(row.name),
    filters: asJson<JobSearchFilters>(row.filters, {} as JobSearchFilters),
    sourceIds: asJson<string[]>(row.source_ids, []),
    enabled: Boolean(row.enabled),
    createdAt: asDate(row.created_at),
    updatedAt: asDate(row.updated_at),
  };
}

function toSchedule(row: Row, savedSearchName?: string): ScheduleView {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    savedSearchId: String(row.saved_search_id),
    savedSearchName: savedSearchName ?? String(row.saved_search_name ?? "Saved search"),
    name: String(row.name),
    cadence: String(row.cadence) as ScheduleView["cadence"],
    timeOfDay: String(row.time_of_day),
    dayOfWeek:
      row.day_of_week === null || row.day_of_week === undefined
        ? null
        : Number(row.day_of_week),
    dayOfMonth:
      row.day_of_month === null || row.day_of_month === undefined
        ? null
        : Number(row.day_of_month),
    timezone: String(row.timezone),
    paused: Boolean(row.paused),
    matchThreshold: Number(row.match_threshold),
    autoPrepare: Boolean(row.auto_prepare),
    submissionMode: String(row.submission_mode) as ScheduleView["submissionMode"],
    nextRunAt: asDate(row.next_run_at),
    lastRunAt: nullableDate(row.last_run_at),
    lastError: asString(row.last_error),
    createdAt: asDate(row.created_at),
    updatedAt: asDate(row.updated_at),
  };
}

function toRun(row: Row): AutomationRunView {
  return {
    id: String(row.id),
    scheduleId: asString(row.schedule_id),
    triggerType: String(row.trigger_type) as AutomationRunView["triggerType"],
    status: String(row.status) as AutomationRunView["status"],
    scheduledFor: nullableDate(row.scheduled_for),
    startedAt: nullableDate(row.started_at),
    finishedAt: nullableDate(row.finished_at),
    stats: asJson<Record<string, unknown>>(row.stats, {}),
    errorCode: asString(row.error_code),
    errorMessage: asString(row.error_message),
    createdAt: asDate(row.created_at),
  };
}

function toTask(row: Row): AutomationTaskView {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    runId: String(row.run_id),
    scheduleId: asString(row.schedule_id),
    taskType: String(row.task_type) as AutomationTaskType,
    status: String(row.status),
    payload: asJson<Record<string, unknown>>(row.payload, {}),
    attemptCount: Number(row.attempt_count ?? 0),
    maxAttempts: Number(row.max_attempts ?? 3),
    availableAt: asDate(row.available_at),
    lastErrorCode: asString(row.last_error_code),
    lastErrorMessage: asString(row.last_error_message),
    result: asJson<Record<string, unknown>>(row.result, {}),
    createdAt: asDate(row.created_at),
    completedAt: nullableDate(row.completed_at),
  };
}

async function attachSavedSearchName(userId: string, row: Row): Promise<ScheduleView> {
  const saved = await getRow(userId, "savedSearches", String(row.saved_search_id));
  return toSchedule(row, saved ? String(saved.name) : "Saved search");
}

async function attachSavedSearchNames(
  userId: string,
  rows: Row[],
): Promise<ScheduleView[]> {
  const names = new Map<string, string>();
  const needed = [...new Set(rows.map((row) => String(row.saved_search_id)))];
  await Promise.all(
    needed.map(async (id) => {
      const saved = await getRow(userId, "savedSearches", id);
      names.set(id, saved ? String(saved.name) : "Saved search");
    }),
  );
  return rows.map((row) => toSchedule(row, names.get(String(row.saved_search_id))));
}

export async function getAutomationPreferences(
  userId: string,
): Promise<AutomationPreferencesInput> {
  const row = await getRow(userId, "preferences", userId);
  if (!row) throw new AppError("NOT_FOUND", "User preferences not found.");
  return {
    enabled: Boolean(row.automation_enabled),
    timezone: String(row.automation_timezone ?? "UTC"),
    maxJobsPerRun: Number(row.automation_max_jobs_per_run ?? 25),
    maxDraftsPerRun: Number(row.automation_max_drafts_per_run ?? 5),
  };
}

export async function updateAutomationPreferences(
  userId: string,
  input: AutomationPreferencesInput,
): Promise<AutomationPreferencesInput> {
  const existing = await getRow(userId, "preferences", userId);
  if (!existing) throw new AppError("NOT_FOUND", "User preferences not found.");
  await saveRow(userId, "preferences", userId, {
    ...existing,
    automation_enabled: input.enabled,
    automation_timezone: input.timezone,
    automation_max_jobs_per_run: input.maxJobsPerRun,
    automation_max_drafts_per_run: input.maxDraftsPerRun,
  });
  return input;
}

export async function createSavedSearch(
  userId: string,
  input: SavedSearchInput,
): Promise<SavedSearchRecord> {
  const id = newId();
  const row = await saveRow(userId, "savedSearches", id, {
    user_id: userId,
    name: input.name,
    filters: input.filters,
    source_ids: input.sourceIds,
    enabled: input.enabled,
  });
  return toSavedSearch(row);
}

export async function listSavedSearches(userId: string): Promise<SavedSearchRecord[]> {
  const rows = await listRows(userId, "savedSearches", {
    orderBy: "created_at",
    direction: "desc",
  });
  return rows.map(toSavedSearch);
}

export async function getSavedSearch(
  userId: string,
  savedSearchId: string,
): Promise<SavedSearchRecord> {
  const row = await getRow(userId, "savedSearches", savedSearchId);
  if (!row || asString(row.user_id) !== userId) {
    throw new AppError("NOT_FOUND", "Saved search not found.");
  }
  return toSavedSearch(row);
}

export async function createSchedule(input: {
  userId: string;
  savedSearchId: string;
  name: string;
  cadence: string;
  timeOfDay: string;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  timezone: string;
  matchThreshold: number;
  autoPrepare: boolean;
  submissionMode: string;
  nextRunAt: Date;
}): Promise<ScheduleView> {
  const saved = await getSavedSearch(input.userId, input.savedSearchId);
  const id = newId();
  const row = await saveRow(input.userId, "searchSchedules", id, {
    user_id: input.userId,
    saved_search_id: input.savedSearchId,
    name: input.name,
    cadence: input.cadence,
    time_of_day: input.timeOfDay,
    day_of_week: input.dayOfWeek,
    day_of_month: input.dayOfMonth,
    timezone: input.timezone,
    paused: false,
    match_threshold: input.matchThreshold,
    auto_prepare: input.autoPrepare,
    submission_mode: input.submissionMode,
    next_run_at: input.nextRunAt.toISOString(),
    last_run_at: null,
    last_error: null,
  });
  return toSchedule(row, saved.name);
}

export async function listSchedules(userId: string): Promise<ScheduleView[]> {
  const rows = await listRows(userId, "searchSchedules", {
    orderBy: "created_at",
    direction: "desc",
  });
  return attachSavedSearchNames(userId, rows);
}

export async function getSchedule(
  userId: string,
  scheduleId: string,
): Promise<ScheduleView> {
  const row = await getRow(userId, "searchSchedules", scheduleId);
  if (!row || asString(row.user_id) !== userId) {
    throw new AppError("NOT_FOUND", "Schedule not found.");
  }
  return attachSavedSearchName(userId, row);
}

export async function listDueSchedules(limit: number): Promise<ScheduleView[]> {
  // Collection-group query over user-owned searchSchedules (REST runQuery on Workers).
  const { getFirestoreDb } = await import("@/lib/db/firestore");
  const db = getFirestoreDb();
  const snapshot = await db.collectionGroup("searchSchedules").get();
  const now = Date.now();
  const due = snapshot.docs
    .map((doc) => ({ id: doc.id, ...(doc.data() as Row) }) as Row)
    .filter((row) => !row.paused && asDate(row.next_run_at).getTime() <= now)
    .sort((a, b) => asDate(a.next_run_at).getTime() - asDate(b.next_run_at).getTime())
    .slice(0, limit);
  return Promise.all(
    due.map(async (row) => {
      const userId = String(row.user_id);
      const saved = await getRow(userId, "savedSearches", String(row.saved_search_id));
      return toSchedule(row, saved ? String(saved.name) : "Saved search");
    }),
  );
}
export async function updateSchedule(
  userId: string,
  scheduleId: string,
  input: UpdateScheduleInput,
): Promise<ScheduleView> {
  const existing = await getRow(userId, "searchSchedules", scheduleId);
  if (!existing || asString(existing.user_id) !== userId) {
    throw new AppError("NOT_FOUND", "Schedule not found.");
  }
  const patch: Row = {};
  const columns: Record<keyof UpdateScheduleInput, string> = {
    name: "name",
    cadence: "cadence",
    timeOfDay: "time_of_day",
    dayOfWeek: "day_of_week",
    dayOfMonth: "day_of_month",
    timezone: "timezone",
    paused: "paused",
    matchThreshold: "match_threshold",
    autoPrepare: "auto_prepare",
    submissionMode: "submission_mode",
  };
  for (const [key, column] of Object.entries(columns)) {
    const value = (input as Record<string, unknown>)[key];
    if (value !== undefined) patch[column] = value;
  }
  const row = (await patchRow(userId, "searchSchedules", scheduleId, patch)) ?? existing;
  return attachSavedSearchName(userId, row);
}

export async function setSchedulePaused(
  userId: string,
  scheduleId: string,
  paused: boolean,
): Promise<ScheduleView> {
  return updateSchedule(userId, scheduleId, { paused });
}

export async function setScheduleNextRunAt(
  userId: string,
  scheduleId: string,
  nextRunAt: Date,
): Promise<ScheduleView> {
  const existing = await getRow(userId, "searchSchedules", scheduleId);
  if (!existing || asString(existing.user_id) !== userId) {
    throw new AppError("NOT_FOUND", "Schedule not found.");
  }
  const row =
    (await patchRow(userId, "searchSchedules", scheduleId, {
      next_run_at: nextRunAt.toISOString(),
    })) ?? existing;
  return attachSavedSearchName(userId, row);
}

export async function deleteSchedule(userId: string, scheduleId: string): Promise<void> {
  const existing = await getRow(userId, "searchSchedules", scheduleId);
  if (!existing || asString(existing.user_id) !== userId) {
    throw new AppError("NOT_FOUND", "Schedule not found.");
  }
  await (
    await import("@/lib/db/firestore")
  ).removeRow(userId, "searchSchedules", scheduleId);
}

export async function updateScheduleAfterRun(
  scheduleId: string,
  nextRunAt: Date,
  error: string | null,
): Promise<void> {
  // scheduleId is globally unique in our model but we need userId; caller context is internal.
  // Find owner via collection group.
  const { getFirestoreDb } = await import("@/lib/db/firestore");
  const db = getFirestoreDb();
  const snapshot = await db.collectionGroup("searchSchedules").get();
  const doc = snapshot.docs.find((d) => d.id === scheduleId);
  if (!doc) return;
  const userId = String((doc.data() as Row).user_id);
  await patchRow(userId, "searchSchedules", scheduleId, {
    last_run_at: nowIso(),
    next_run_at: nextRunAt.toISOString(),
    last_error: error,
  });
}

export type NewAutomationTask = {
  taskType: AutomationTaskType;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  maxAttempts: number;
};

export async function createRunWithTasks(input: {
  id?: string;
  userId: string;
  scheduleId: string | null;
  triggerType: "manual" | "schedule" | "dispatcher";
  idempotencyKey: string;
  scheduledFor: Date | null;
  tasks: NewAutomationTask[];
}): Promise<{ run: AutomationRunView; created: boolean }> {
  const runId = input.id ?? newId();
  return withTransaction(async (tx) => {
    // READS FIRST (Firestore requires all reads before writes)
    const existingRun = await tx.get(input.userId, "automationRuns", runId);
    // Check idempotency by key: list runs and find matching key (no direct index; runs are per-user so small)
    const existingByKey =
      existingRun?.idempotency_key === input.idempotencyKey
        ? existingRun
        : ((await tx.list(input.userId, "automationRuns")).find(
            (r) => r.idempotency_key === input.idempotencyKey,
          ) ?? null);

    const existingTasks = new Map<string, Row | null>();
    for (const task of input.tasks) {
      const taskId = deterministicId("automation-task", task.idempotencyKey);
      existingTasks.set(taskId, await tx.get(input.userId, "automationTasks", taskId));
    }

    // WRITES
    if (existingByKey) {
      return { run: toRun(existingByKey), created: false };
    }

    const runData: Row = {
      user_id: input.userId,
      schedule_id: input.scheduleId,
      trigger_type: input.triggerType,
      idempotency_key: input.idempotencyKey,
      status: "queued",
      scheduled_for: input.scheduledFor ? input.scheduledFor.toISOString() : null,
      started_at: null,
      finished_at: null,
      stats: {},
      error_code: null,
      error_message: null,
    };
    tx.set(input.userId, "automationRuns", runId, runData);

    for (const task of input.tasks) {
      const taskId = deterministicId("automation-task", task.idempotencyKey);
      if (existingTasks.get(taskId)) continue;
      tx.set(input.userId, "automationTasks", taskId, {
        user_id: input.userId,
        run_id: runId,
        schedule_id: input.scheduleId,
        task_type: task.taskType,
        idempotency_key: task.idempotencyKey,
        status: "queued",
        payload: task.payload,
        result: {},
        attempt_count: 0,
        max_attempts: task.maxAttempts,
        available_at: nowIso(),
        locked_at: null,
        lock_owner: null,
        last_error_code: null,
        last_error_message: null,
        completed_at: null,
      });
    }

    tx.logAudit(input.userId, "automation.run_created", "automation_run", {
      triggerType: input.triggerType,
      tasks: input.tasks.length,
      runId,
    });

    return { run: toRun({ ...runData, id: runId, created_at: nowIso() }), created: true };
  });
}

export async function startRun(runId: string): Promise<void> {
  // runId is known; we need userId. Use collection group lookup.
  const { getFirestoreDb } = await import("@/lib/db/firestore");
  const db = getFirestoreDb();
  const snapshot = await db.collectionGroup("automationRuns").get();
  const doc = snapshot.docs.find((d) => d.id === runId);
  if (!doc) return;
  const row = { id: doc.id, ...(doc.data() as Row) } as Row;
  if (row.status !== "queued") return;
  const userId = String(row.user_id);
  await patchRow(userId, "automationRuns", runId, {
    status: "running",
    started_at: nowIso(),
  });
}

export async function finishRun(input: {
  runId: string;
  status: AutomationRunView["status"];
  stats: Record<string, unknown>;
  errorCode?: string | null;
  errorMessage?: string | null;
}): Promise<void> {
  const { getFirestoreDb } = await import("@/lib/db/firestore");
  const db = getFirestoreDb();
  const snapshot = await db.collectionGroup("automationRuns").get();
  const doc = snapshot.docs.find((d) => d.id === input.runId);
  if (!doc) return;
  const userId = String((doc.data() as Row).user_id);
  await patchRow(userId, "automationRuns", input.runId, {
    status: input.status,
    stats: input.stats,
    error_code: input.errorCode ?? null,
    error_message: input.errorMessage ?? null,
    finished_at: nowIso(),
  });
}

export async function getRun(userId: string, runId: string): Promise<AutomationRunView> {
  const row = await getRow(userId, "automationRuns", runId);
  if (!row || asString(row.user_id) !== userId) {
    throw new AppError("NOT_FOUND", "Automation run not found.");
  }
  return toRun(row);
}

export async function listRuns(
  userId: string,
  options: { scheduleId?: string; limit?: number } = {},
): Promise<AutomationRunView[]> {
  const rows = await listRows(userId, "automationRuns", {
    where: options.scheduleId ? { schedule_id: options.scheduleId } : undefined,
    orderBy: "created_at",
    direction: "desc",
    limit: Math.min(Math.max(options.limit ?? 50, 1), 200),
  });
  return rows.map(toRun);
}

export async function listTasks(
  userId: string,
  options: { runId?: string; limit?: number } = {},
): Promise<AutomationTaskView[]> {
  const rows = await listRows(userId, "automationTasks", {
    where: options.runId ? { run_id: options.runId } : undefined,
    orderBy: "created_at",
    direction: "desc",
    limit: Math.min(Math.max(options.limit ?? 100, 1), 500),
  });
  return rows.map(toTask);
}

export async function getTaskResult(
  runId: string,
  taskType: AutomationTaskType,
): Promise<Record<string, unknown>> {
  // Need userId; locate via collection group.
  const { getFirestoreDb } = await import("@/lib/db/firestore");
  const db = getFirestoreDb();
  const snapshot = await db.collectionGroup("automationTasks").get();
  const matches = snapshot.docs
    .map((d) => ({ id: d.id, ...(d.data() as Row) }) as Row)
    .filter(
      (r) => r.run_id === runId && r.task_type === taskType && r.status === "succeeded",
    )
    .sort((a, b) => {
      const left = a.completed_at ? asDate(a.completed_at).getTime() : 0;
      const right = b.completed_at ? asDate(b.completed_at).getTime() : 0;
      return right - left;
    });
  return asJson<Record<string, unknown>>(matches[0]?.result, {});
}
function taskLockKey(taskId: string): string {
  return deterministicId("automation-task-lock", taskId);
}

function scheduleLockKey(scheduleId: string): string {
  return deterministicId("automation-schedule-lock", scheduleId);
}

function isLockExpired(lock: Row | null, nowMs: number): boolean {
  if (!lock) return true;
  const expiresAt = lock.expires_at ? new Date(String(lock.expires_at)).getTime() : 0;
  return expiresAt <= nowMs;
}

export async function releaseStaleLocks(staleAfterMs: number): Promise<void> {
  const nowMs = Date.now();
  const cutoffIso = new Date(nowMs - staleAfterMs).toISOString();

  // Release expired/stale global locks.
  const locks = await (
    await import("@/lib/db/firestore")
  ).listGlobalRows("automationLocks");
  for (const lock of locks) {
    const expiresAt = lock.expires_at ? new Date(String(lock.expires_at)).getTime() : 0;
    if (expiresAt < nowMs - staleAfterMs) {
      await (
        await import("@/lib/db/firestore")
      ).removeGlobalRow("automationLocks", String(lock.id));
    }
  }

  // Re-queue stale running tasks (collection group scan).
  const { getFirestoreDb } = await import("@/lib/db/firestore");
  const db = getFirestoreDb();
  const snapshot = await db.collectionGroup("automationTasks").get();
  const staleTasks = snapshot.docs
    .map((d) => ({ id: d.id, ...(d.data() as Row) }) as Row)
    .filter((r) => {
      if (r.status !== "running") return false;
      if (!r.locked_at) return true;
      return String(r.locked_at) < cutoffIso;
    });
  for (const task of staleTasks) {
    const userId = String(task.user_id);
    await patchRow(userId, "automationTasks", String(task.id), {
      status: "queued",
      locked_at: null,
      lock_owner: null,
      available_at: nowIso(),
    });
  }
}

export async function claimTasks(input: {
  limit: number;
  owner: string;
  lockTtlMs: number;
}): Promise<AutomationTaskView[]> {
  // Find candidates across users via collection group (read-only scan), then claim each in a transaction.
  const { getFirestoreDb } = await import("@/lib/db/firestore");
  const db = getFirestoreDb();
  const snapshot = await db.collectionGroup("automationTasks").get();
  const nowMs = Date.now();
  const candidates = snapshot.docs
    .map((d) => ({ id: d.id, ...(d.data() as Row) }) as Row)
    .filter((r) => r.status === "queued" && asDate(r.available_at).getTime() <= nowMs)
    .sort((a, b) => asDate(a.created_at).getTime() - asDate(b.created_at).getTime())
    .slice(0, Math.max(input.limit * 3, input.limit)); // overfetch; some may lose race

  const claimed: AutomationTaskView[] = [];
  for (const candidate of candidates) {
    if (claimed.length >= input.limit) break;
    const taskId = String(candidate.id);
    const userId = String(candidate.user_id);
    const scheduleId = asString(candidate.schedule_id);

    try {
      const claimedTask = await withTransaction(async (tx) => {
        // READS FIRST
        const task = await tx.get(userId, "automationTasks", taskId);
        const tLockId = taskLockKey(taskId);
        const taskLock = await tx.getGlobal("automationLocks", tLockId);
        const sLockId = scheduleId ? scheduleLockKey(scheduleId) : null;
        const scheduleLock = sLockId
          ? await tx.getGlobal("automationLocks", sLockId)
          : null;

        // DECIDE
        if (!task || task.status !== "queued") return null;
        if (asDate(task.available_at).getTime() > Date.now()) return null;
        if (!isLockExpired(taskLock, Date.now())) return null;
        if (sLockId && !isLockExpired(scheduleLock, Date.now())) return null;

        // WRITES
        const expiresAt = new Date(Date.now() + input.lockTtlMs).toISOString();
        tx.setGlobal("automationLocks", tLockId, {
          lock_key: `automation-task-lock:${taskId}`,
          lock_owner: input.owner,
          expires_at: expiresAt,
        });
        if (sLockId && scheduleId) {
          tx.setGlobal("automationLocks", sLockId, {
            lock_key: `automation-schedule:${scheduleId}`,
            lock_owner: input.owner,
            expires_at: expiresAt,
          });
        }
        tx.update(userId, "automationTasks", taskId, {
          status: "running",
          attempt_count: Number(task.attempt_count ?? 0) + 1,
          locked_at: nowIso(),
          lock_owner: input.owner,
        });

        return toTask({
          ...task,
          status: "running",
          attempt_count: Number(task.attempt_count ?? 0) + 1,
          locked_at: nowIso(),
          lock_owner: input.owner,
        });
      });
      if (claimedTask) claimed.push(claimedTask);
    } catch {
      // Contention / transaction conflict: skip this candidate.
    }
  }
  return claimed;
}

export async function finishTask(input: {
  taskId: string;
  userId: string;
  status: AutomationTaskStatus;
  result: Record<string, unknown>;
  errorCode?: string | null;
  errorMessage?: string | null;
  availableAt?: Date | null;
}): Promise<AutomationTaskView> {
  return withTransaction(async (tx) => {
    // READS
    const task = await tx.get(input.userId, "automationTasks", input.taskId);
    if (!task) throw new AppError("NOT_FOUND", "Task not found.");
    if (asString(task.user_id) !== input.userId) {
      throw new AppError("FORBIDDEN", "You do not have access to this task.");
    }
    if (task.status !== "running") {
      throw new AppError("CONFLICT", "Task is no longer running.");
    }

    // WRITES
    const completed =
      input.status === "succeeded" ||
      input.status === "failed" ||
      input.status === "dead_letter" ||
      input.status === "skipped" ||
      input.status === "cancelled";
    const patch: Row = {
      status: input.status,
      result: input.result,
      last_error_code: input.errorCode ?? null,
      last_error_message: input.errorMessage ?? null,
      locked_at: null,
      lock_owner: null,
      completed_at: completed ? nowIso() : null,
    };
    if (input.availableAt) {
      patch.available_at = input.availableAt.toISOString();
    }
    tx.update(input.userId, "automationTasks", input.taskId, patch);
    tx.deleteGlobal("automationLocks", taskLockKey(input.taskId));
    const scheduleId = asString(task.schedule_id);
    if (scheduleId) {
      tx.deleteGlobal("automationLocks", scheduleLockKey(scheduleId));
    }

    return toTask({ ...task, ...patch, id: input.taskId });
  });
}

export async function logAutomationEvent(input: {
  userId: string;
  runId?: string | null;
  taskId?: string | null;
  eventType: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const id = newId();
  await saveRow(input.userId, "automationEvents", id, {
    user_id: input.userId,
    run_id: input.runId ?? null,
    task_id: input.taskId ?? null,
    event_type: input.eventType,
    metadata: input.metadata ?? {},
  });
}

export async function listAutomationEvents(
  userId: string,
  limit = 100,
): Promise<
  Array<{
    id: string;
    runId: string | null;
    taskId: string | null;
    eventType: string;
    metadata: Record<string, unknown>;
    createdAt: Date;
  }>
> {
  const rows = await listRows(userId, "automationEvents", {
    orderBy: "created_at",
    direction: "desc",
    limit: Math.min(Math.max(limit, 1), 500),
  });
  return rows.map((row) => ({
    id: String(row.id),
    runId: asString(row.run_id),
    taskId: asString(row.task_id),
    eventType: String(row.event_type),
    metadata: asJson<Record<string, unknown>>(row.metadata, {}),
    createdAt: asDate(row.created_at),
  }));
}

export function newTaskId(): string {
  return newId();
}
