import "server-only";

import { getServerEnv } from "@/env";
import {
  buildUserDataExport,
  createDeletionRequest,
  createExportRequest,
  getDeletionRequest,
  getRetentionSettings,
  listAuditEvents,
  listDeletionRequests,
  markExportRequest,
  processDeletionRequests,
  subjectHash,
  updateRetentionSettings,
} from "@/lib/db/repositories/privacy";
import { logAutomationEvent } from "@/lib/db/repositories/automation";
import type {
  DeletionRequestInput,
  RetentionSettingsInput,
} from "@/lib/validation/privacy";

export async function getPrivacyOverview(userId: string) {
  const [retention, auditEvents, deletionRequests] = await Promise.all([
    getRetentionSettings(userId),
    listAuditEvents(userId, 100),
    listDeletionRequests(userId),
  ]);
  return { retention, auditEvents, deletionRequests };
}

export async function exportUserData(userId: string) {
  const request = await createExportRequest(userId);
  try {
    const exportData = await buildUserDataExport(userId);
    await markExportRequest(userId, request.id, "ready", {
      rowCounts: Object.fromEntries(
        Object.entries((exportData.tables as Record<string, unknown[]>) ?? {}).map(
          ([k, v]) => [k, Array.isArray(v) ? v.length : 0],
        ),
      ),
    });
    await logAutomationEvent({
      userId,
      eventType: "privacy.export_completed",
      metadata: { requestId: request.id, subjectHash: subjectHash(userId) },
    });
    return exportData;
  } catch (error) {
    await markExportRequest(userId, request.id, "failed", {
      message: error instanceof Error ? error.message : "Export failed.",
    });
    throw error;
  }
}

export async function requestDeletion(userId: string, input: DeletionRequestInput) {
  const request = await createDeletionRequest(userId, input);
  await logAutomationEvent({
    userId,
    eventType: "privacy.deletion_requested",
    metadata: { requestId: request.id, subjectHash: subjectHash(userId) },
  });
  return request;
}

export async function getDeletionRequestForUser(userId: string, requestId: string) {
  return getDeletionRequest(userId, requestId);
}

export async function listDeletionRequestsForUser(userId: string) {
  return listDeletionRequests(userId);
}

export async function updateRetentionSettingsForUser(
  userId: string,
  input: RetentionSettingsInput,
) {
  return updateRetentionSettings(userId, input);
}

export async function processPendingDeletionRequests(limit = 10) {
  const env = getServerEnv();
  void env.DATA_RETENTION_DAYS; // retention is configured; deletion is explicit/request-driven.
  return processDeletionRequests({ limit });
}
