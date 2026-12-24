import "server-only";

import { createHash } from "node:crypto";
import { getServerEnv } from "@/env";
import {
  appendAuditEvent,
  deleteUserAuditEvents,
  deleteUserCollections,
  getRow,
  listGlobalRows,
  listRows,
  newId,
  nowIso,
  patchRow,
  saveGlobalRow,
  saveRow,
  withTransaction,
  type Row,
} from "@/lib/db/firestore";
import { getFirebaseAdmin } from "@/lib/firebase/server";
import { AppError } from "@/lib/errors";
import type {
  DeletionRequestInput,
  RetentionSettingsInput,
} from "@/lib/validation/privacy";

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
  const payload = asJson<Row>(row.payload, {});
  return {
    id: String(row.id),
    eventType: String(row.event_type),
    entityType: String(row.entity_type),
    entityId:
      asString(row.entity_id) ??
      asString(row.entity_id_text) ??
      asString(payload.entity_id) ??
      asString(payload.entityId),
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

export function subjectHash(userId: string): string {
  const env = getServerEnv();
  const salt = env.FIREBASE_PROJECT_ID ?? "";
  return createHash("sha256").update(`${salt}:${userId}`).digest("hex");
}

export async function getRetentionSettings(userId: string): Promise<RetentionSettings> {
  const row = await getRow(userId, "preferences", userId);
  if (!row) {
    const env = getServerEnv();
    return {
      dataRetentionDays: env.DATA_RETENTION_DAYS,
      aiRawDataRetentionDays: env.AI_RAW_DATA_RETENTION_DAYS,
    };
  }
  return {
    dataRetentionDays: Number(row.data_retention_days ?? 365),
    aiRawDataRetentionDays: Number(row.ai_raw_data_retention_days ?? 30),
  };
}

export async function updateRetentionSettings(
  userId: string,
  input: RetentionSettingsInput,
): Promise<RetentionSettings> {
  const existing = await getRow(userId, "preferences", userId);
  if (!existing) throw new AppError("NOT_FOUND", "Preferences not found.");

  await saveRow(userId, "preferences", userId, {
    ...existing,
    data_retention_days: input.dataRetentionDays,
    ai_raw_data_retention_days: input.aiRawDataRetentionDays,
  });

  await appendAuditEvent(userId, "privacy.retention_updated", "user_preferences", {
    dataRetentionDays: input.dataRetentionDays,
    aiRawDataRetentionDays: input.aiRawDataRetentionDays,
    subject_hash: subjectHash(userId),
  });

  return {
    dataRetentionDays: input.dataRetentionDays,
    aiRawDataRetentionDays: input.aiRawDataRetentionDays,
  };
}

export async function listAuditEvents(
  userId: string,
  limit = 100,
): Promise<AuditEventRecord[]> {
  const safeLimit = Math.min(Math.max(limit, 1), 200);
  const rows = await listGlobalRows("auditEvents", {
    where: { user_id: userId },
    orderBy: "created_at",
    direction: "desc",
    limit: safeLimit,
  });
  return rows.map(toAuditEvent);
}

export async function createDeletionRequest(
  userId: string,
  input: DeletionRequestInput,
): Promise<DeletionRequestRecord> {
  const hash = subjectHash(userId);
  return withTransaction(async (tx) => {
    // READS FIRST
    const existing =
      (await tx.list(userId, "userDeletionRequests"))
        .filter((row) => row.status === "requested")
        .sort((a, b) =>
          String(b.requested_at ?? "").localeCompare(String(a.requested_at ?? "")),
        )[0] ?? null;

    // WRITES
    if (existing) {
      return toDeletionRequest(existing);
    }

    const id = newId();
    const row: Row = {
      user_id: userId,
      subject_hash: hash,
      status: "requested",
      confirmation_phrase: input.confirmationPhrase,
      requested_at: nowIso(),
      completed_at: null,
      metadata: {
        reason: input.reason?.trim() || null,
        requestedBy: "user",
      },
    };
    tx.set(userId, "userDeletionRequests", id, row);
    // Store subject_hash/entity_id_text at top level to match audit schema intent.
    tx.setGlobal("auditEvents", newId(), {
      user_id: userId,
      event_type: "privacy.deletion_requested",
      entity_type: "user_deletion_request",
      entity_id: id,
      entity_id_text: id,
      subject_hash: hash,
      payload: { status: "requested" },
      metadata: {},
    });

    return toDeletionRequest({ ...row, id, created_at: nowIso() });
  });
}

export async function getDeletionRequest(
  userId: string,
  id: string,
): Promise<DeletionRequestRecord> {
  const row = await getRow(userId, "userDeletionRequests", id);
  if (!row || asString(row.user_id) !== userId) {
    throw new AppError("NOT_FOUND", "Deletion request not found.");
  }
  return toDeletionRequest(row);
}

export async function listDeletionRequests(
  userId: string,
): Promise<DeletionRequestRecord[]> {
  const rows = await listRows(userId, "userDeletionRequests", {
    orderBy: "requested_at",
    direction: "desc",
  });
  return rows.map(toDeletionRequest);
}

export async function createExportRequest(userId: string): Promise<ExportRequestRecord> {
  const id = newId();
  const row = await saveRow(userId, "dataExportRequests", id, {
    user_id: userId,
    status: "requested",
    requested_at: nowIso(),
    expires_at: null,
    metadata: { requestedBy: "user" },
  });
  return toExportRequest(row);
}

export async function markExportRequest(
  userId: string,
  id: string,
  status: ExportRequestRecord["status"],
  metadata: Record<string, unknown>,
): Promise<ExportRequestRecord> {
  const existing = await getRow(userId, "dataExportRequests", id);
  if (!existing || asString(existing.user_id) !== userId) {
    throw new AppError("NOT_FOUND", "Export request not found.");
  }
  const expiresAt =
    status === "ready" ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() : null;
  const row =
    (await patchRow(userId, "dataExportRequests", id, {
      status,
      expires_at: expiresAt,
      metadata: {
        ...asJson<Record<string, unknown>>(existing.metadata, {}),
        ...metadata,
      },
    })) ?? existing;
  return toExportRequest(row);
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
export async function buildUserDataExport(
  userId: string,
): Promise<Record<string, unknown>> {
  const { USER_COLLECTIONS } = await import("@/lib/db/firestore");
  const tableData: Record<string, unknown[]> = {};

  for (const collection of USER_COLLECTIONS) {
    const rows = await listRows(userId, collection);
    tableData[collection] = rows.map(
      (row) => serializeValue(row) as Record<string, unknown>,
    );
  }

  const userRow = await (
    await import("@/lib/db/firestore")
  ).getGlobalRow("users", userId);
  const user = userRow
    ? (serializeValue({
        id: userRow.id,
        email: userRow.email,
        display_name: userRow.display_name,
        photo_url: userRow.photo_url,
        status: userRow.status,
        created_at: userRow.created_at,
        updated_at: userRow.updated_at,
        deleted_at: userRow.deleted_at,
      }) as Record<string, unknown>)
    : null;

  // Include audit events for this user (global collection).
  tableData["auditEvents"] = (await listAuditEvents(userId, 200)).map(
    (row) => serializeValue(row) as Record<string, unknown>,
  );

  return {
    generatedAt: new Date().toISOString(),
    user,
    tables: tableData,
  };
}

export type DeletionProcessingSummary = {
  scanned: number;
  completed: number;
  failed: number;
  results: Array<{ id: string; status: "completed" | "failed"; message?: string }>;
};

export async function processDeletionRequests(options?: {
  limit?: number;
}): Promise<DeletionProcessingSummary> {
  const limit = Math.min(Math.max(options?.limit ?? 10, 1), 50);

  // Find requested deletion requests across users via collection group scan.
  const { getFirestoreDb } = await import("@/lib/db/firestore");
  const db = getFirestoreDb();
  const snapshot = await db.collectionGroup("userDeletionRequests").get();
  const pending = snapshot.docs
    .map((d) => ({ id: d.id, ...(d.data() as Row) }) as Row)
    .filter((r) => r.status === "requested")
    .sort((a, b) =>
      String(a.requested_at ?? "").localeCompare(String(b.requested_at ?? "")),
    )
    .slice(0, limit);

  const summary: DeletionProcessingSummary = {
    scanned: pending.length,
    completed: 0,
    failed: 0,
    results: [],
  };

  for (const row of pending) {
    const requestId = String(row.id);
    const userId = String(row.user_id);
    const hash = String(row.subject_hash);
    try {
      const userRow = await (
        await import("@/lib/db/firestore")
      ).getGlobalRow("users", userId);
      const firebaseUid = asString(userRow?.firebase_uid) ?? asString(userRow?.id);
      if (!firebaseUid) {
        throw new AppError("NOT_FOUND", "User record not found for deletion request.");
      }

      // Mark request completed before deleting user-owned data (the request doc will be deleted with user data;
      // we record a pseudonymous audit event after).
      await withTransaction(async (tx) => {
        const locked = await tx.get(userId, "userDeletionRequests", requestId);
        if (!locked || String(locked.status) !== "requested") {
          throw new AppError("CONFLICT", "Deletion request is no longer pending.");
        }
        tx.update(userId, "userDeletionRequests", requestId, {
          status: "completed",
          completed_at: nowIso(),
        });
      });

      // Delete user-owned subcollections/user doc and user audit events (global).
      await deleteUserCollections(userId);
      await deleteUserAuditEvents(userId);

      // Record pseudonymous completion audit event (no user_id) so trail survives deletion.
      await saveGlobalRow("auditEvents", newId(), {
        user_id: null,
        event_type: "privacy.deletion_completed",
        entity_type: "user_deletion_request",
        entity_id_text: requestId,
        subject_hash: hash,
        payload: { status: "completed", processedBy: "internal" },
        metadata: {},
      });

      // Delete Firebase Auth user after DB deletion succeeds.
      try {
        const admin = getFirebaseAdmin();
        await admin.auth.deleteUser(firebaseUid);
      } catch (error) {
        await saveGlobalRow("auditEvents", newId(), {
          user_id: null,
          event_type: "privacy.deletion_auth_cleanup_failed",
          entity_type: "user_deletion_request",
          entity_id_text: requestId,
          subject_hash: hash,
          payload: {
            status: "completed_db_only",
            message:
              error instanceof Error ? error.message : "Firebase Auth deletion failed.",
          },
          metadata: {},
        });
      }

      summary.completed += 1;
      summary.results.push({ id: requestId, status: "completed" });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Deletion processing failed.";
      summary.failed += 1;
      summary.results.push({ id: requestId, status: "failed", message });
      try {
        await patchRow(userId, "userDeletionRequests", requestId, {
          metadata: {
            ...asJson<Record<string, unknown>>(row.metadata, {}),
            lastError: message,
            lastErrorAt: new Date().toISOString(),
          },
        });
      } catch {
        // best-effort
      }
    }
  }

  return summary;
}
