import "server-only";

import { randomUUID } from "node:crypto";
import { query, transaction } from "@/lib/db/client";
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

type Row = Record<string, unknown>;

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

function toSchedule(row: Row): ScheduleView {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    savedSearchId: String(row.saved_search_id),
    savedSearchName: String(row.saved_search_name ?? "Saved search"),
    name: String(row.name),
    cadence: String(row.cadence) as ScheduleView["cadence"],
    timeOfDay: String(row.time_of_day),
    dayOfWeek: row.day_of_week === null ? null : Number(row.day_of_week),
    dayOfMonth: row.day_of_month === null ? null : Number(row.day_of_month),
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

export async function getAutomationPreferences(
  userId: string,
): Promise<AutomationPreferencesInput> {
  const { rows } = await query<Row>(
    `SELECT automation_enabled, automation_timezone, automation_max_jobs_per_run,
            automation_max_drafts_per_run
     FROM user_preferences WHERE user_id = $1`,
    [userId],
  );
  const row = rows[0];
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
  const { rowCount } = await query(
    `UPDATE user_preferences
     SET automation_enabled = $2, automation_timezone = $3,
         automation_max_jobs_per_run = $4, automation_max_drafts_per_run = $5,
         updated_at = now()
     WHERE user_id = $1`,
    [userId, input.enabled, input.timezone, input.maxJobsPerRun, input.maxDraftsPerRun],
  );
  if (!rowCount) throw new AppError("NOT_FOUND", "User preferences not found.");
  return input;
}

export async function createSavedSearch(
  userId: string,
  input: SavedSearchInput,
): Promise<SavedSearchRecord> {
  const { rows } = await query<Row>(
    `INSERT INTO saved_searches (user_id, name, filters, source_ids, enabled)
     VALUES ($1,$2,$3::jsonb,$4::jsonb,$5) RETURNING *`,
    [
      userId,
      input.name,
      JSON.stringify(input.filters),
      JSON.stringify(input.sourceIds),
      input.enabled,
    ],
  );
  return toSavedSearch(rows[0]);
}

export async function listSavedSearches(userId: string): Promise<SavedSearchRecord[]> {
  const { rows } = await query<Row>(
    `SELECT * FROM saved_searches WHERE user_id = $1 ORDER BY created_at DESC`,
    [userId],
  );
  return rows.map(toSavedSearch);
}

export async function getSavedSearch(
  userId: string,
  savedSearchId: string,
): Promise<SavedSearchRecord> {
  const { rows } = await query<Row>(
    `SELECT * FROM saved_searches WHERE id = $1 AND user_id = $2`,
    [savedSearchId, userId],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", "Saved search not found.");
  return toSavedSearch(rows[0]);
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
  const { rows } = await query<Row>(
    `INSERT INTO search_schedules (
       user_id, saved_search_id, name, cadence, time_of_day, day_of_week, day_of_month,
       timezone, match_threshold, auto_prepare, submission_mode, next_run_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *,
       (SELECT name FROM saved_searches WHERE id = $2) AS saved_search_name`,
    [
      input.userId,
      input.savedSearchId,
      input.name,
      input.cadence,
      input.timeOfDay,
      input.dayOfWeek,
      input.dayOfMonth,
      input.timezone,
      input.matchThreshold,
      input.autoPrepare,
      input.submissionMode,
      input.nextRunAt,
    ],
  );
  return toSchedule(rows[0]);
}

function scheduleSelect(): string {
  return `SELECT s.*, ss.name AS saved_search_name
          FROM search_schedules s
          JOIN saved_searches ss ON ss.id = s.saved_search_id`;
}

export async function listSchedules(userId: string): Promise<ScheduleView[]> {
  const { rows } = await query<Row>(
    `${scheduleSelect()} WHERE s.user_id = $1 ORDER BY s.created_at DESC`,
    [userId],
  );
  return rows.map(toSchedule);
}

export async function getSchedule(
  userId: string,
  scheduleId: string,
): Promise<ScheduleView> {
  const { rows } = await query<Row>(
    `${scheduleSelect()} WHERE s.id = $1 AND s.user_id = $2`,
    [scheduleId, userId],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", "Schedule not found.");
  return toSchedule(rows[0]);
}

export async function listDueSchedules(limit: number): Promise<ScheduleView[]> {
  const { rows } = await query<Row>(
    `${scheduleSelect()} WHERE s.paused = false AND s.next_run_at <= now()
     ORDER BY s.next_run_at ASC LIMIT $1`,
    [limit],
  );
  return rows.map(toSchedule);
}

export async function updateSchedule(
  userId: string,
  scheduleId: string,
  input: UpdateScheduleInput,
): Promise<ScheduleView> {
  const values: unknown[] = [userId, scheduleId];
  const param = (value: unknown): string => `$${values.push(value)}`;
  const sets: string[] = ["updated_at = now()"];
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
    if (value !== undefined) sets.push(`${column} = ${param(value)}`);
  }
  const { rows } = await query<Row>(
    `UPDATE search_schedules SET ${sets.join(", ")}
     WHERE user_id = $1 AND id = $2 RETURNING *`,
    values,
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", "Schedule not found.");
  const saved = await getSavedSearch(userId, String(rows[0].saved_search_id));
  return toSchedule({ ...rows[0], saved_search_name: saved.name });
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
  const { rows } = await query<Row>(
    `UPDATE search_schedules SET next_run_at = $3, updated_at = now()
     WHERE user_id = $1 AND id = $2 RETURNING *`,
    [userId, scheduleId, nextRunAt],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", "Schedule not found.");
  const saved = await getSavedSearch(userId, String(rows[0].saved_search_id));
  return toSchedule({ ...rows[0], saved_search_name: saved.name });
}

export async function deleteSchedule(userId: string, scheduleId: string): Promise<void> {
  const { rowCount } = await query(
    `DELETE FROM search_schedules WHERE id = $1 AND user_id = $2`,
    [scheduleId, userId],
  );
  if (!rowCount) throw new AppError("NOT_FOUND", "Schedule not found.");
}

export async function updateScheduleAfterRun(
  scheduleId: string,
  nextRunAt: Date,
  error: string | null,
): Promise<void> {
  await query(
    `UPDATE search_schedules
     SET last_run_at = now(), next_run_at = $2, last_error = $3, updated_at = now()
     WHERE id = $1`,
    [scheduleId, nextRunAt, error],
  );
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
  return transaction(async (client) => {
    const inserted = await client.query<Row>(
      `INSERT INTO automation_runs (id, user_id, schedule_id, trigger_type, idempotency_key, scheduled_for)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (idempotency_key) DO NOTHING RETURNING *`,
      [
        input.id ?? randomUUID(),
        input.userId,
        input.scheduleId,
        input.triggerType,
        input.idempotencyKey,
        input.scheduledFor,
      ],
    );
    const runRow = inserted.rows[0];
    if (!runRow) {
      const existing = await client.query<Row>(
        `SELECT * FROM automation_runs WHERE idempotency_key = $1`,
        [input.idempotencyKey],
      );
      if (!existing.rows[0]) throw new AppError("INTERNAL_ERROR", "Run lookup failed.");
      return { run: toRun(existing.rows[0]), created: false };
    }

    for (const task of input.tasks) {
      await client.query(
        `INSERT INTO automation_tasks
           (user_id, run_id, schedule_id, task_type, idempotency_key, payload, max_attempts)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)
         ON CONFLICT (idempotency_key) DO NOTHING`,
        [
          input.userId,
          runRow.id,
          input.scheduleId,
          task.taskType,
          task.idempotencyKey,
          JSON.stringify(task.payload),
          task.maxAttempts,
        ],
      );
    }
    await client.query(
      `INSERT INTO automation_events (user_id, run_id, event_type, metadata)
       VALUES ($1,$2,$3,$4::jsonb)`,
      [
        input.userId,
        runRow.id,
        "automation.run_created",
        JSON.stringify({ triggerType: input.triggerType, tasks: input.tasks.length }),
      ],
    );
    return { run: toRun(runRow), created: true };
  });
}

export async function startRun(runId: string): Promise<void> {
  await query(
    `UPDATE automation_runs SET status = 'running', started_at = now()
     WHERE id = $1 AND status = 'queued'`,
    [runId],
  );
}

export async function finishRun(input: {
  runId: string;
  status: AutomationRunView["status"];
  stats: Record<string, unknown>;
  errorCode?: string | null;
  errorMessage?: string | null;
}): Promise<void> {
  await query(
    `UPDATE automation_runs
     SET status = $2, stats = $3::jsonb, error_code = $4, error_message = $5,
         finished_at = now()
     WHERE id = $1`,
    [
      input.runId,
      input.status,
      JSON.stringify(input.stats),
      input.errorCode ?? null,
      input.errorMessage ?? null,
    ],
  );
}

export async function getRun(userId: string, runId: string): Promise<AutomationRunView> {
  const { rows } = await query<Row>(
    `SELECT * FROM automation_runs WHERE id = $1 AND user_id = $2`,
    [runId, userId],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", "Automation run not found.");
  return toRun(rows[0]);
}

export async function listRuns(
  userId: string,
  options: { scheduleId?: string; limit?: number } = {},
): Promise<AutomationRunView[]> {
  const values: unknown[] = [userId];
  const conditions = ["user_id = $1"];
  if (options.scheduleId) {
    values.push(options.scheduleId);
    conditions.push(`schedule_id = $${values.length}`);
  }
  values.push(Math.min(Math.max(options.limit ?? 50, 1), 200));
  const { rows } = await query<Row>(
    `SELECT * FROM automation_runs WHERE ${conditions.join(" AND ")}
     ORDER BY created_at DESC LIMIT $${values.length}`,
    values,
  );
  return rows.map(toRun);
}

export async function listTasks(
  userId: string,
  options: { runId?: string; limit?: number } = {},
): Promise<AutomationTaskView[]> {
  const values: unknown[] = [userId];
  const conditions = ["user_id = $1"];
  if (options.runId) {
    values.push(options.runId);
    conditions.push(`run_id = $${values.length}`);
  }
  values.push(Math.min(Math.max(options.limit ?? 100, 1), 500));
  const { rows } = await query<Row>(
    `SELECT * FROM automation_tasks WHERE ${conditions.join(" AND ")}
     ORDER BY created_at DESC LIMIT $${values.length}`,
    values,
  );
  return rows.map(toTask);
}

export async function getTaskResult(
  runId: string,
  taskType: AutomationTaskType,
): Promise<Record<string, unknown>> {
  const { rows } = await query<Row>(
    `SELECT result FROM automation_tasks
     WHERE run_id = $1 AND task_type = $2 AND status = 'succeeded'
     ORDER BY completed_at DESC LIMIT 1`,
    [runId, taskType],
  );
  return asJson<Record<string, unknown>>(rows[0]?.result, {});
}

export async function releaseStaleLocks(staleAfterMs: number): Promise<void> {
  await transaction(async (client) => {
    const stale = await client.query<Row>(
      `SELECT lock_key, lock_owner FROM automation_locks
       WHERE expires_at < now() - ($1 * interval '1 millisecond')`,
      [staleAfterMs],
    );
    for (const row of stale.rows) {
      await client.query(`DELETE FROM automation_locks WHERE lock_key = $1`, [
        row.lock_key,
      ]);
    }
    await client.query(
      `UPDATE automation_tasks
       SET status = 'queued', locked_at = NULL, lock_owner = NULL, available_at = now(),
           updated_at = now()
       WHERE status = 'running'
         AND (locked_at IS NULL OR locked_at < now() - ($1 * interval '1 millisecond'))`,
      [staleAfterMs],
    );
  });
}

async function acquireLock(
  client: { query: (text: string, values?: unknown[]) => Promise<{ rows: Row[] }> },
  lockKey: string,
  owner: string,
  ttlMs: number,
): Promise<boolean> {
  const result = await client.query(
    `INSERT INTO automation_locks (lock_key, lock_owner, expires_at)
     VALUES ($1,$2, now() + ($3 * interval '1 millisecond'))
     ON CONFLICT (lock_key) DO UPDATE
       SET lock_owner = EXCLUDED.lock_owner, expires_at = EXCLUDED.expires_at
       WHERE automation_locks.expires_at <= now()
     RETURNING lock_key`,
    [lockKey, owner, ttlMs],
  );
  return Boolean(result.rows[0]);
}

export async function claimTasks(input: {
  limit: number;
  owner: string;
  lockTtlMs: number;
}): Promise<AutomationTaskView[]> {
  return transaction(async (client) => {
    const candidates = await client.query<Row>(
      `SELECT * FROM automation_tasks
       WHERE status = 'queued' AND available_at <= now()
         AND NOT EXISTS (
           SELECT 1 FROM automation_locks
           WHERE lock_key = 'automation-task-lock:' || automation_tasks.id::text
             AND expires_at > now()
         )
       ORDER BY created_at ASC
       LIMIT $1
       FOR UPDATE SKIP LOCKED`,
      [input.limit],
    );
    const claimed: AutomationTaskView[] = [];
    for (const row of candidates.rows) {
      const taskId = String(row.id);
      const locked = await acquireLock(
        client,
        `automation-task-lock:${taskId}`,
        input.owner,
        input.lockTtlMs,
      );
      if (!locked) continue;
      if (row.schedule_id) {
        const scheduleLocked = await acquireLock(
          client,
          `automation-schedule:${String(row.schedule_id)}`,
          input.owner,
          input.lockTtlMs,
        );
        if (!scheduleLocked) continue;
      }
      const updated = await client.query<Row>(
        `UPDATE automation_tasks
         SET status = 'running', attempt_count = attempt_count + 1,
             locked_at = now(), lock_owner = $2, updated_at = now()
         WHERE id = $1 AND status = 'queued' RETURNING *`,
        [taskId, input.owner],
      );
      if (updated.rows[0]) claimed.push(toTask(updated.rows[0]));
    }
    return claimed;
  });
}

async function releaseTaskLocks(
  client: {
    query: (text: string, values?: unknown[]) => Promise<unknown>;
  },
  task: { id: string; scheduleId: string | null },
): Promise<void> {
  await client.query(`DELETE FROM automation_locks WHERE lock_key = $1`, [
    `automation-task-lock:${task.id}`,
  ]);
  if (task.scheduleId) {
    await client.query(`DELETE FROM automation_locks WHERE lock_key = $1`, [
      `automation-schedule:${task.scheduleId}`,
    ]);
  }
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
  return transaction(async (client) => {
    const updated = await client.query<Row>(
      `UPDATE automation_tasks
       SET status = $3, result = $4::jsonb, last_error_code = $5,
           last_error_message = $6, available_at = COALESCE($7, available_at),
           locked_at = NULL, lock_owner = NULL, updated_at = now(),
           completed_at = CASE WHEN $3 IN ('succeeded','failed','dead_letter','skipped','cancelled')
             THEN now() ELSE NULL END
       WHERE id = $1 AND user_id = $2 AND status = 'running' RETURNING *`,
      [
        input.taskId,
        input.userId,
        input.status,
        JSON.stringify(input.result),
        input.errorCode ?? null,
        input.errorMessage ?? null,
        input.availableAt ?? null,
      ],
    );
    if (!updated.rows[0]) throw new AppError("CONFLICT", "Task is no longer running.");
    await releaseTaskLocks(client, {
      id: input.taskId,
      scheduleId: asString(updated.rows[0].schedule_id),
    });
    return toTask(updated.rows[0]);
  });
}

export async function logAutomationEvent(input: {
  userId: string;
  runId?: string | null;
  taskId?: string | null;
  eventType: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  await query(
    `INSERT INTO automation_events (user_id, run_id, task_id, event_type, metadata)
     VALUES ($1,$2,$3,$4,$5::jsonb)`,
    [
      input.userId,
      input.runId ?? null,
      input.taskId ?? null,
      input.eventType,
      JSON.stringify(input.metadata ?? {}),
    ],
  );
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
  const { rows } = await query<Row>(
    `SELECT * FROM automation_events WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [userId, Math.min(Math.max(limit, 1), 500)],
  );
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
  return randomUUID();
}
