import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { getServerEnv } from "@/env";
import { query, transaction } from "@/lib/db/client";
import { getFirebaseAdmin } from "@/lib/firebase/server";
import { AppError } from "@/lib/errors";
import type {
  DeletionRequestInput,
  RetentionSettingsInput,
} from "@/lib/validation/privacy";

type Row = Record<string, unknown>;

export type RetentionSettings = {
  dataRetentionDays: number;
  aiRawDataRetentionDays: number;
};

export type AuditEventRecord = {
  id: string;
  eventType: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
};

export type DeletionRequestRecord = {
  id: string;
  userId: string;
  subjectHash: string;
  status: "requested" | "completed" | "cancelled";
  requestedAt: Date;
  completedAt: Date | null;
  metadata: Record<string, unknown>;
};

export type ExportRequestRecord = {
  id: string;
  userId: string;
  status: "requested" | "ready" | "expired" | "failed";
  requestedAt: Date;
  expiresAt: Date | null;
  metadata: Record<string, unknown>;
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

function mergeMetadata(row: Row): Record<string, unknown> {
  const payload = asJson<Record<string, unknown>>(row.payload, {});
  const metadata = asJson<Record<string, unknown>>(row.metadata, {});
  return { ...payload, ...metadata };
}

function toAuditEvent(row: Row): AuditEventRecord {
  return {
    id: String(row.id),
    eventType: String(row.event_type),
    entityType: String(row.entity_type),
    entityId: asString(row.entity_id) ?? asString(row.entity_id_text),
    metadata: mergeMetadata(row),
    createdAt: asDate(row.created_at),
  };
}

function toDeletionRequest(row: Row): DeletionRequestRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    subjectHash: String(row.subject_hash),
    status: String(row.status) as DeletionRequestRecord["status"],
    requestedAt: asDate(row.requested_at),
    completedAt: nullableDate(row.completed_at),
    metadata: asJson<Record<string, unknown>>(row.metadata, {}),
  };
}

function toExportRequest(row: Row): ExportRequestRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    status: String(row.status) as ExportRequestRecord["status"],
    requestedAt: asDate(row.requested_at),
    expiresAt: nullableDate(row.expires_at),
    metadata: asJson<Record<string, unknown>>(row.metadata, {}),
  };
}

function quoteIdentifier(value: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(value)) {
    throw new AppError("INTERNAL_ERROR", "Unexpected database identifier.");
  }
  return `"${value}"`;
}

export function subjectHash(userId: string): string {
  const env = getServerEnv();
  const salt = env.FIREBASE_PROJECT_ID ?? "";
  return createHash("sha256").update(`${salt}:${userId}`).digest("hex");
}

export async function getRetentionSettings(userId: string): Promise<RetentionSettings> {
  const { rows } = await query<Row>(
    `SELECT data_retention_days, ai_raw_data_retention_days
     FROM user_preferences WHERE user_id = $1`,
    [userId],
  );
  if (!rows[0]) {
    const env = getServerEnv();
    return {
      dataRetentionDays: env.DATA_RETENTION_DAYS,
      aiRawDataRetentionDays: env.AI_RAW_DATA_RETENTION_DAYS,
    };
  }
  return {
    dataRetentionDays: Number(rows[0].data_retention_days ?? 365),
    aiRawDataRetentionDays: Number(rows[0].ai_raw_data_retention_days ?? 30),
  };
}

export async function updateRetentionSettings(
  userId: string,
  input: RetentionSettingsInput,
): Promise<RetentionSettings> {
  const { rows } = await query<Row>(
    `UPDATE user_preferences
     SET data_retention_days = $2, ai_raw_data_retention_days = $3, updated_at = now()
     WHERE user_id = $1
     RETURNING data_retention_days, ai_raw_data_retention_days`,
    [userId, input.dataRetentionDays, input.aiRawDataRetentionDays],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", "Preferences not found.");

  await query(
    `INSERT INTO audit_events (user_id, event_type, entity_type, subject_hash, metadata)
     VALUES ($1, 'privacy.retention_updated', 'user_preferences', $2, $3::jsonb)`,
    [
      userId,
      subjectHash(userId),
      JSON.stringify({
        dataRetentionDays: input.dataRetentionDays,
        aiRawDataRetentionDays: input.aiRawDataRetentionDays,
      }),
    ],
  );

  return {
    dataRetentionDays: Number(rows[0].data_retention_days),
    aiRawDataRetentionDays: Number(rows[0].ai_raw_data_retention_days),
  };
}

export async function listAuditEvents(
  userId: string,
  limit = 100,
): Promise<AuditEventRecord[]> {
  const safeLimit = Math.min(Math.max(limit, 1), 200);
  const { rows } = await query<Row>(
    `SELECT id, event_type, entity_type, entity_id, entity_id_text, metadata, payload, created_at
     FROM audit_events
     WHERE user_id = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [userId, safeLimit],
  );
  return rows.map(toAuditEvent);
}

export async function createDeletionRequest(
  userId: string,
  input: DeletionRequestInput,
): Promise<DeletionRequestRecord> {
  const hash = subjectHash(userId);
  return transaction(async (client) => {
    const existing = await client.query<Row>(
      `SELECT id FROM user_deletion_requests
       WHERE user_id = $1 AND status = 'requested'
       ORDER BY requested_at DESC LIMIT 1`,
      [userId],
    );
    if (existing.rows[0]) {
      const { rows } = await client.query<Row>(
        `SELECT * FROM user_deletion_requests WHERE id = $1 AND user_id = $2`,
        [existing.rows[0].id, userId],
      );
      return toDeletionRequest(rows[0]);
    }

    const { rows } = await client.query<Row>(
      `INSERT INTO user_deletion_requests (
         id, user_id, subject_hash, status, confirmation_phrase, metadata
       ) VALUES ($1,$2,$3,'requested',$4,$5::jsonb)
       RETURNING *`,
      [
        randomUUID(),
        userId,
        hash,
        input.confirmationPhrase,
        JSON.stringify({
          reason: input.reason?.trim() || null,
          requestedBy: "user",
        }),
      ],
    );

    await client.query(
      `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id, entity_id_text, subject_hash, metadata)
       VALUES ($1, 'privacy.deletion_requested', 'user_deletion_request', $2, $2::text, $3, $4::jsonb)`,
      [userId, rows[0].id, hash, JSON.stringify({ status: "requested" })],
    );

    return toDeletionRequest(rows[0]);
  });
}

export async function getDeletionRequest(
  userId: string,
  id: string,
): Promise<DeletionRequestRecord> {
  const { rows } = await query<Row>(
    `SELECT * FROM user_deletion_requests WHERE id = $1 AND user_id = $2`,
    [id, userId],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", "Deletion request not found.");
  return toDeletionRequest(rows[0]);
}

export async function listDeletionRequests(
  userId: string,
): Promise<DeletionRequestRecord[]> {
  const { rows } = await query<Row>(
    `SELECT * FROM user_deletion_requests WHERE user_id = $1 ORDER BY requested_at DESC`,
    [userId],
  );
  return rows.map(toDeletionRequest);
}

export async function createExportRequest(userId: string): Promise<ExportRequestRecord> {
  const { rows } = await query<Row>(
    `INSERT INTO data_export_requests (id, user_id, status, metadata)
     VALUES ($1,$2,'requested',$3::jsonb)
     RETURNING *`,
    [randomUUID(), userId, JSON.stringify({ requestedBy: "user" })],
  );
  return toExportRequest(rows[0]);
}

export async function markExportRequest(
  userId: string,
  id: string,
  status: ExportRequestRecord["status"],
  metadata: Record<string, unknown>,
): Promise<ExportRequestRecord> {
  const expiresAt =
    status === "ready" ? new Date(Date.now() + 24 * 60 * 60 * 1000) : null;
  const { rows } = await query<Row>(
    `UPDATE data_export_requests
     SET status = $3, expires_at = $4, metadata = COALESCE(metadata, '{}'::jsonb) || $5::jsonb
     WHERE id = $1 AND user_id = $2
     RETURNING *`,
    [id, userId, status, expiresAt, JSON.stringify(metadata)],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", "Export request not found.");
  return toExportRequest(rows[0]);
}

function serializeValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value))
    return { type: "Buffer", encoding: "base64", data: value.toString("base64") };
  if (Array.isArray(value)) return value.map(serializeValue);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      out[key] = serializeValue(inner);
    }
    return out;
  }
  return value;
}

async function listUserScopedTables(): Promise<string[]> {
  const { rows } = await query<Row>(
    `SELECT table_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND column_name = 'user_id'
     GROUP BY table_name
     ORDER BY table_name`,
  );
  return rows.map((row) => String(row.table_name));
}

export async function buildUserDataExport(
  userId: string,
): Promise<Record<string, unknown>> {
  const tables = await listUserScopedTables();
  const tableData: Record<string, unknown[]> = {};

  for (const table of tables) {
    const q = quoteIdentifier(table);
    const { rows } = await query<Row>(`SELECT * FROM ${q} WHERE user_id = $1`, [userId]);
    tableData[table] = rows.map((row) => serializeValue(row) as Record<string, unknown>);
  }

  const userResult = await query<Row>(
    `SELECT id, email, display_name, photo_url, status, created_at, updated_at, deleted_at
     FROM users WHERE id = $1`,
    [userId],
  );

  return {
    generatedAt: new Date().toISOString(),
    user: userResult.rows[0]
      ? (serializeValue(userResult.rows[0]) as Record<string, unknown>)
      : null,
    tables: tableData,
  };
}

export type DeletionProcessingSummary = {
  scanned: number;
  completed: number;
  failed: number;
  results: Array<{ id: string; status: "completed" | "failed"; message?: string }>;
};

async function deleteUserOwnedRows(
  client: {
    query: (
      text: string,
      values?: unknown[],
    ) => Promise<{ rows: Row[]; rowCount: number | null }>;
  },
  userId: string,
): Promise<void> {
  const tablesResult = await client.query(
    `SELECT table_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND column_name = 'user_id'
     GROUP BY table_name
     ORDER BY table_name`,
    [],
  );
  const tables = tablesResult.rows
    .map((row) => String(row.table_name))
    .filter((name) => name !== "users");

  // Best-effort ordered deletion using savepoints to survive FK ordering issues.
  const pending = new Set(tables);
  for (let pass = 0; pass < 3 && pending.size > 0; pass += 1) {
    for (const table of [...pending]) {
      const q = quoteIdentifier(table);
      const savepoint = `sp_${table.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 40)}`;
      try {
        await client.query(`SAVEPOINT ${savepoint}`);
        await client.query(`DELETE FROM ${q} WHERE user_id = $1`, [userId]);
        await client.query(`RELEASE SAVEPOINT ${savepoint}`);
        pending.delete(table);
      } catch {
        await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        await client.query(`RELEASE SAVEPOINT ${savepoint}`);
      }
    }
  }

  // Final attempt without savepoint for remaining tables (surfaces real errors).
  for (const table of pending) {
    const q = quoteIdentifier(table);
    await client.query(`DELETE FROM ${q} WHERE user_id = $1`, [userId]);
  }

  await client.query(`DELETE FROM users WHERE id = $1`, [userId]);
}

export async function processDeletionRequests(options?: {
  limit?: number;
}): Promise<DeletionProcessingSummary> {
  const limit = Math.min(Math.max(options?.limit ?? 10, 1), 50);
  const { rows } = await query<Row>(
    `SELECT id, user_id, subject_hash, metadata
     FROM user_deletion_requests
     WHERE status = 'requested'
     ORDER BY requested_at ASC
     LIMIT $1`,
    [limit],
  );

  const summary: DeletionProcessingSummary = {
    scanned: rows.length,
    completed: 0,
    failed: 0,
    results: [],
  };

  for (const row of rows) {
    const requestId = String(row.id);
    const userId = String(row.user_id);
    const hash = String(row.subject_hash);
    try {
      const userResult = await query<Row>(
        `SELECT firebase_uid FROM users WHERE id = $1`,
        [userId],
      );
      const firebaseUid = asString(userResult.rows[0]?.firebase_uid);
      if (!firebaseUid) {
        throw new AppError("NOT_FOUND", "User record not found for deletion request.");
      }

      await transaction(async (client) => {
        const locked = await client.query<Row>(
          `SELECT id, status FROM user_deletion_requests WHERE id = $1 FOR UPDATE`,
          [requestId],
        );
        if (!locked.rows[0] || String(locked.rows[0].status) !== "requested") {
          throw new AppError("CONFLICT", "Deletion request is no longer pending.");
        }

        await deleteUserOwnedRows(client, userId);

        await client.query(
          `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id_text, subject_hash, metadata)
           VALUES (NULL, 'privacy.deletion_completed', 'user_deletion_request', $1, $2, $3::jsonb)`,
          [
            requestId,
            hash,
            JSON.stringify({ status: "completed", processedBy: "internal" }),
          ],
        );
      });

      // Delete Firebase Auth user after DB deletion succeeds.
      try {
        const admin = getFirebaseAdmin();
        await admin.auth.deleteUser(firebaseUid);
      } catch (error) {
        // DB is already deleted; record a pseudonymous failure event for operator follow-up.
        await query(
          `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id_text, subject_hash, metadata)
           VALUES (NULL, 'privacy.deletion_auth_cleanup_failed', 'user_deletion_request', $1, $2, $3::jsonb)`,
          [
            requestId,
            hash,
            JSON.stringify({
              status: "completed_db_only",
              message:
                error instanceof Error ? error.message : "Firebase Auth deletion failed.",
            }),
          ],
        );
      }

      summary.completed += 1;
      summary.results.push({ id: requestId, status: "completed" });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Deletion processing failed.";
      summary.failed += 1;
      summary.results.push({ id: requestId, status: "failed", message });
      await query(
        `UPDATE user_deletion_requests
         SET metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb
         WHERE id = $1 AND status = 'requested'`,
        [
          requestId,
          JSON.stringify({ lastError: message, lastErrorAt: new Date().toISOString() }),
        ],
      ).catch(() => undefined);
    }
  }

  return summary;
}
