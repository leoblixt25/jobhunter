import "server-only";

import { AppError } from "@/lib/errors";
import {
  appendAuditEvent,
  deterministicId,
  getGlobalRow,
  getRow,
  listRows,
  newId,
  nowIso,
  saveRow,
  withTransaction,
  type Row,
} from "@/lib/db/firestore";
import {
  applicationStatusForSubmissionStatus,
  assertApplicationTransition,
} from "@/lib/submissions/state-machine";
import type { ApplicationStatus, SubmissionStatus } from "@/lib/submissions/types";
import type { ArtifactType, SubmissionSettingsInput } from "@/lib/validation/submission";

export type ApplicationRecord = {
  id: string;
  userId: string;
  jobId: string;
  status: ApplicationStatus;
  baseDocumentId: string | null;
  matchId: string | null;
  notes: string | null;
  approvedPackageHash: string | null;
  submittedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ApplicationSummary = ApplicationRecord & {
  jobTitle: string;
  jobEmployer: string;
  applicationUrl: string;
};

export type ApplicationArtifactRecord = {
  id: string;
  userId: string;
  applicationId: string;
  artifactType: ArtifactType;
  sourceId: string;
  version: number;
  status: "draft" | "approved" | "archived";
  contentHash: string;
  storageRef: string | null;
  metadata: Record<string, unknown>;
  approvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ApplicationApprovalRecord = {
  id: string;
  userId: string;
  applicationId: string;
  approvalType: "draft_package" | "submission" | "legal_attestation";
  artifactHash: string;
  packageHash: string;
  autoApproval: boolean;
  legalAttestationConfirmedAt: Date | null;
  legalAttestationHash: string | null;
  notes: string | null;
  createdAt: Date;
};

export type SubmissionRecord = {
  id: string;
  userId: string;
  applicationId: string;
  jobId: string;
  providerKey: string;
  connectorId: string | null;
  mode: "authorized_api" | "assisted";
  status: SubmissionStatus;
  idempotencyKey: string;
  approvedPackageHash: string;
  payloadSnapshot: Record<string, unknown>;
  destinationUrl: string | null;
  externalSubmissionId: string | null;
  submittedAt: Date | null;
  failureCode: string | null;
  failureMessage: string | null;
  attemptCount: number;
  nextAttemptAt: Date | null;
  legalAttestationConfirmationCount: number;
  createdAt: Date;
  updatedAt: Date;
};

export type SubmissionAttemptRecord = {
  id: string;
  userId: string;
  submissionId: string;
  attemptNo: number;
  status: "started" | "succeeded" | "failed" | "cancelled";
  idempotencyKey: string;
  requestSummary: Record<string, unknown>;
  responsePayload: Record<string, unknown>;
  errorCode: string | null;
  errorMessage: string | null;
  startedAt: Date;
  finishedAt: Date | null;
  createdAt: Date;
};

export type SubmissionSettingsRecord = SubmissionSettingsInput & {
  userId: string;
  defaultCvDocumentId: string | null;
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

function toApplication(row: Row): ApplicationRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    jobId: String(row.job_id),
    status: String(row.status) as ApplicationStatus,
    baseDocumentId: asString(row.base_document_id),
    matchId: asString(row.match_id),
    notes: asString(row.notes),
    approvedPackageHash: asString(row.approved_package_hash),
    submittedAt: nullableDate(row.submitted_at),
    createdAt: asDate(row.created_at),
    updatedAt: asDate(row.updated_at),
  };
}

function toApplicationSummary(row: Row): ApplicationSummary {
  return {
    ...toApplication(row),
    jobTitle: asString(row.job_title) ?? "",
    jobEmployer: asString(row.job_employer) ?? "",
    applicationUrl: asString(row.application_url) ?? "",
  };
}

function toArtifact(row: Row): ApplicationArtifactRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    applicationId: String(row.application_id),
    artifactType: String(row.artifact_type) as ArtifactType,
    sourceId: String(row.source_id),
    version: Number(row.version),
    status: String(row.status) as ApplicationArtifactRecord["status"],
    contentHash: String(row.content_hash),
    storageRef: asString(row.storage_ref),
    metadata: asJson<Record<string, unknown>>(row.metadata, {}),
    approvedAt: nullableDate(row.approved_at),
    createdAt: asDate(row.created_at),
    updatedAt: asDate(row.updated_at),
  };
}

function toApproval(row: Row): ApplicationApprovalRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    applicationId: String(row.application_id),
    approvalType: String(row.approval_type) as ApplicationApprovalRecord["approvalType"],
    artifactHash: String(row.artifact_hash),
    packageHash: String(row.package_hash),
    autoApproval: Boolean(row.auto_approval),
    legalAttestationConfirmedAt: nullableDate(row.legal_attestation_confirmed_at),
    legalAttestationHash: asString(row.legal_attestation_hash),
    notes: asString(row.notes),
    createdAt: asDate(row.created_at),
  };
}

function toSubmission(row: Row): SubmissionRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    applicationId: String(row.application_id),
    jobId: String(row.job_id),
    providerKey: String(row.provider_key),
    connectorId: asString(row.connector_id),
    mode: String(row.mode) as SubmissionRecord["mode"],
    status: String(row.status) as SubmissionStatus,
    idempotencyKey: String(row.idempotency_key),
    approvedPackageHash: String(row.approved_package_hash),
    payloadSnapshot: asJson<Record<string, unknown>>(row.payload_snapshot, {}),
    destinationUrl: asString(row.destination_url),
    externalSubmissionId: asString(row.external_submission_id),
    submittedAt: nullableDate(row.submitted_at),
    failureCode: asString(row.failure_code),
    failureMessage: asString(row.failure_message),
    attemptCount: Number(row.attempt_count ?? 0),
    nextAttemptAt: nullableDate(row.next_attempt_at),
    legalAttestationConfirmationCount: Number(
      row.legal_attestation_confirmation_count ?? 0,
    ),
    createdAt: asDate(row.created_at),
    updatedAt: asDate(row.updated_at),
  };
}

function toAttempt(row: Row): SubmissionAttemptRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    submissionId: String(row.submission_id),
    attemptNo: Number(row.attempt_no),
    status: String(row.status) as SubmissionAttemptRecord["status"],
    idempotencyKey: String(row.idempotency_key),
    requestSummary: asJson<Record<string, unknown>>(row.request_summary, {}),
    responsePayload: asJson<Record<string, unknown>>(row.response_payload, {}),
    errorCode: asString(row.error_code),
    errorMessage: asString(row.error_message),
    startedAt: asDate(row.started_at),
    finishedAt: nullableDate(row.finished_at),
    createdAt: asDate(row.created_at),
  };
}

function toSettings(row: Row): SubmissionSettingsRecord {
  return {
    userId: String(row.user_id),
    approvalMode: String(row.approval_mode) as SubmissionSettingsInput["approvalMode"],
    autoSubmitEnabled: Boolean(row.auto_submit_enabled),
    autoSubmitRequiresIndividualConfirmation: Boolean(
      row.auto_submit_requires_individual_confirmation,
    ),
    autoSubmitMaxPerDay: Number(row.auto_submit_max_per_day ?? 0),
    defaultCvDocumentId: asString(row.default_cv_document_id),
  };
}

export async function getOrCreateApplication(input: {
  userId: string;
  jobId: string;
  baseDocumentId?: string;
  notes?: string;
}): Promise<ApplicationRecord> {
  const id = deterministicId("application", input.userId, input.jobId);
  const existing = await getRow(input.userId, "applications", id);
  const row = await saveRow(input.userId, "applications", id, {
    ...(existing ?? {}),
    id,
    user_id: input.userId,
    job_id: input.jobId,
    status: existing?.status ?? "draft",
    base_document_id: input.baseDocumentId ?? existing?.base_document_id ?? null,
    match_id: existing?.match_id ?? null,
    notes: input.notes?.trim() || existing?.notes || null,
    approved_package_hash: existing?.approved_package_hash ?? null,
    submitted_at: existing?.submitted_at ?? null,
  });
  return toApplication(row);
}

export async function getApplication(
  userId: string,
  applicationId: string,
): Promise<ApplicationRecord> {
  const row = await getRow(userId, "applications", applicationId);
  if (!row || String(row.user_id) !== userId) {
    throw new AppError("NOT_FOUND", "Application not found.");
  }
  return toApplication(row);
}

export async function listApplications(userId: string): Promise<ApplicationSummary[]> {
  const applications = await listRows(userId, "applications", {
    orderBy: "updated_at",
    direction: "desc",
  });
  const jobs = await listRows(userId, "jobs");
  const jobsById = new Map(jobs.map((job) => [String(job.id), job]));

  return applications
    .filter((application) => String(application.user_id) === userId)
    .map((application) => {
      const job = jobsById.get(String(application.job_id));
      return toApplicationSummary({
        ...application,
        job_title: job?.title ?? "",
        job_employer: job?.employer ?? "",
        application_url: job?.application_url ?? "",
      });
    });
}

export async function updateApplicationStatus(input: {
  userId: string;
  applicationId: string;
  from: ApplicationStatus | ApplicationStatus[];
  to: ApplicationStatus;
  approvedPackageHash?: string | null;
  submittedAt?: Date | null;
  auditEvent?: string;
  auditPayload?: Record<string, unknown>;
}): Promise<ApplicationRecord> {
  const fromStates = Array.isArray(input.from) ? input.from : [input.from];
  for (const from of fromStates) {
    assertApplicationTransition(from, input.to);
  }

  return withTransaction(async (tx) => {
    const existing = await tx.get(input.userId, "applications", input.applicationId);
    if (
      !existing ||
      String(existing.user_id) !== input.userId ||
      !fromStates.includes(String(existing.status) as ApplicationStatus)
    ) {
      throw new AppError("CONFLICT", "Application state changed. Reload and retry.");
    }

    const now = nowIso();
    const updated: Row = {
      ...existing,
      status: input.to,
      approved_package_hash:
        input.approvedPackageHash !== undefined
          ? input.approvedPackageHash
          : (existing.approved_package_hash ?? null),
      submitted_at:
        input.submittedAt !== undefined
          ? input.submittedAt
            ? input.submittedAt.toISOString()
            : null
          : (existing.submitted_at ?? null),
      updated_at: now,
    };

    tx.set(input.userId, "applications", input.applicationId, updated);
    if (input.auditEvent) {
      tx.logAudit(input.userId, input.auditEvent, "application", {
        entityId: input.applicationId,
        ...(input.auditPayload ?? { from: input.from, to: input.to }),
      });
    }
    return toApplication(updated);
  });
}

export async function createArtifactVersion(input: {
  userId: string;
  applicationId: string;
  artifactType: ArtifactType;
  sourceId: string;
  version: number;
  contentHash: string;
  metadata?: Record<string, unknown>;
  storageRef?: string;
}): Promise<ApplicationArtifactRecord> {
  return withTransaction(async (tx) => {
    const artifactId = deterministicId(
      "artifact",
      input.userId,
      input.applicationId,
      input.artifactType,
      input.sourceId,
      input.version,
    );
    const existing = await tx.get(input.userId, "applicationArtifacts", artifactId);

    if (existing) {
      if (String(existing.content_hash) !== input.contentHash) {
        throw new AppError(
          "CONFLICT",
          "An approved artifact version cannot be changed. Create a new version instead.",
        );
      }
      if (existing.status === "approved") return toArtifact(existing);

      const updated: Row = {
        ...existing,
        updated_at: nowIso(),
      };
      tx.set(input.userId, "applicationArtifacts", artifactId, updated);
      return toArtifact(updated);
    }

    const now = nowIso();
    const row: Row = {
      id: artifactId,
      user_id: input.userId,
      application_id: input.applicationId,
      artifact_type: input.artifactType,
      source_id: input.sourceId,
      version: input.version,
      status: "draft",
      content_hash: input.contentHash,
      storage_ref: input.storageRef ?? null,
      metadata: input.metadata ?? {},
      approved_at: null,
      created_at: now,
      updated_at: now,
    };

    tx.set(input.userId, "applicationArtifacts", artifactId, row);
    tx.logAudit(input.userId, "application.artifact_created", "application_artifact", {
      entityId: artifactId,
      artifactType: input.artifactType,
      version: input.version,
    });
    return toArtifact(row);
  });
}

export async function listArtifacts(
  userId: string,
  applicationId: string,
  status?: ApplicationArtifactRecord["status"],
): Promise<ApplicationArtifactRecord[]> {
  const rows = await listRows(userId, "applicationArtifacts", {
    where: { application_id: applicationId, ...(status ? { status } : {}) },
  });
  return rows
    .sort((a, b) => {
      const typeCmp = String(a.artifact_type ?? "").localeCompare(
        String(b.artifact_type ?? ""),
      );
      if (typeCmp !== 0) return typeCmp;
      return Number(b.version ?? 0) - Number(a.version ?? 0);
    })
    .map(toArtifact);
}

export async function approveArtifacts(input: {
  userId: string;
  applicationId: string;
  artifactIds: string[];
  packageHash: string;
}): Promise<ApplicationArtifactRecord[]> {
  return withTransaction(async (tx) => {
    const existingRows: Row[] = [];
    for (const artifactId of input.artifactIds) {
      const row = await tx.get(input.userId, "applicationArtifacts", artifactId);
      if (
        !row ||
        String(row.user_id) !== input.userId ||
        String(row.application_id) !== input.applicationId
      ) {
        throw new AppError("NOT_FOUND", "An artifact could not be approved.");
      }
      existingRows.push(row);
    }

    const now = nowIso();
    const approvedRows: Row[] = existingRows.map((row) => ({
      ...row,
      status: "approved",
      approved_at: now,
      updated_at: now,
    }));

    for (const row of approvedRows) {
      tx.set(input.userId, "applicationArtifacts", String(row.id), row);
    }
    tx.logAudit(input.userId, "application.artifacts_approved", "application", {
      entityId: input.applicationId,
      count: approvedRows.length,
      packageHash: input.packageHash,
    });

    return approvedRows.map(toArtifact);
  });
}

export async function createApproval(input: {
  userId: string;
  applicationId: string;
  approvalType: ApplicationApprovalRecord["approvalType"];
  artifactHash: string;
  packageHash: string;
  autoApproval?: boolean;
  legalAttestationConfirmedAt?: Date | null;
  legalAttestationHash?: string | null;
  notes?: string;
}): Promise<ApplicationApprovalRecord> {
  const now = nowIso();
  const row: Row = {
    id: newId(),
    user_id: input.userId,
    application_id: input.applicationId,
    approval_type: input.approvalType,
    artifact_hash: input.artifactHash,
    package_hash: input.packageHash,
    auto_approval: input.autoApproval ?? false,
    legal_attestation_confirmed_at: input.legalAttestationConfirmedAt
      ? input.legalAttestationConfirmedAt.toISOString()
      : null,
    legal_attestation_hash: input.legalAttestationHash ?? null,
    notes: input.notes?.trim() || null,
    created_at: now,
    updated_at: now,
  };

  const saved = await saveRow(input.userId, "applicationApprovals", String(row.id), row);
  await appendAuditEvent(input.userId, "application.approved", "application", {
    entityId: input.applicationId,
    approvalType: input.approvalType,
    packageHash: input.packageHash,
    autoApproval: input.autoApproval ?? false,
  });
  return toApproval(saved);
}

export async function getLatestApproval(input: {
  userId: string;
  applicationId: string;
  approvalType: ApplicationApprovalRecord["approvalType"];
  packageHash?: string;
}): Promise<ApplicationApprovalRecord | null> {
  const rows = await listRows(input.userId, "applicationApprovals", {
    where: {
      application_id: input.applicationId,
      approval_type: input.approvalType,
      ...(input.packageHash ? { package_hash: input.packageHash } : {}),
    },
    orderBy: "created_at",
    direction: "desc",
    limit: 1,
  });
  return rows[0] ? toApproval(rows[0]) : null;
}

export async function getSubmissionSettings(
  userId: string,
): Promise<SubmissionSettingsRecord> {
  const row = await getRow(userId, "preferences", userId);
  if (!row) {
    return {
      userId,
      approvalMode: "manual",
      autoSubmitEnabled: false,
      autoSubmitRequiresIndividualConfirmation: true,
      autoSubmitMaxPerDay: 0,
      defaultCvDocumentId: null,
    };
  }
  return toSettings(row);
}

export async function updateSubmissionSettings(
  userId: string,
  input: SubmissionSettingsInput,
): Promise<SubmissionSettingsRecord> {
  return withTransaction(async (tx) => {
    const existing = await tx.get(userId, "preferences", userId);
    if (!existing) throw new AppError("NOT_FOUND", "Preferences not found.");

    const updated: Row = {
      ...existing,
      user_id: userId,
      approval_mode: input.approvalMode,
      auto_submit_enabled: input.autoSubmitEnabled,
      auto_submit_requires_individual_confirmation:
        input.autoSubmitRequiresIndividualConfirmation,
      auto_submit_max_per_day: input.autoSubmitMaxPerDay,
      updated_at: nowIso(),
    };

    tx.set(userId, "preferences", userId, updated);
    tx.logAudit(userId, "submission_settings.updated", "user_preferences", {
      approvalMode: input.approvalMode,
      autoSubmitEnabled: input.autoSubmitEnabled,
      autoSubmitMaxPerDay: input.autoSubmitMaxPerDay,
    });

    return toSettings(updated);
  });
}

async function findSubmissionByIdempotencyKeyInTx(
  tx: {
    getGlobal: (
      collection: "users" | "auditEvents" | "automationLocks",
      id: string,
    ) => Promise<Row | null>;
  },
  idempotencyKey: string,
): Promise<Row | null> {
  return tx.getGlobal(
    "automationLocks",
    deterministicId("submission_idempotency", idempotencyKey),
  );
}

export async function findSubmissionByIdempotencyKey(
  idempotencyKey: string,
): Promise<SubmissionRecord | null> {
  const pointer = await getGlobalRow(
    "automationLocks",
    deterministicId("submission_idempotency", idempotencyKey),
  );
  if (!pointer) return null;
  const userId = asString(pointer.user_id);
  const submissionId = asString(pointer.submission_id);
  if (!userId || !submissionId) return null;
  const row = await getRow(userId, "submissions", submissionId);
  return row ? toSubmission(row) : null;
}

export async function getSubmission(
  userId: string,
  submissionId: string,
): Promise<SubmissionRecord> {
  const row = await getRow(userId, "submissions", submissionId);
  if (!row || String(row.user_id) !== userId) {
    throw new AppError("NOT_FOUND", "Submission not found.");
  }
  return toSubmission(row);
}

export async function listSubmissions(
  userId: string,
  applicationId?: string,
): Promise<SubmissionRecord[]> {
  const rows = await listRows(userId, "submissions", {
    where: applicationId ? { application_id: applicationId } : undefined,
    orderBy: "created_at",
    direction: "desc",
  });
  return rows.map(toSubmission);
}

export async function createSubmissionRecord(input: {
  userId: string;
  applicationId: string;
  jobId: string;
  providerKey: string;
  connectorId: string | null;
  mode: SubmissionRecord["mode"];
  idempotencyKey: string;
  approvedPackageHash: string;
  payloadSnapshot: Record<string, unknown>;
  destinationUrl: string;
  legalAttestationConfirmationCount: number;
}): Promise<SubmissionRecord> {
  return withTransaction(async (tx) => {
    const pointerId = deterministicId("submission_idempotency", input.idempotencyKey);
    const pointer = await findSubmissionByIdempotencyKeyInTx(tx, input.idempotencyKey);

    if (pointer) {
      const existingId = asString(pointer.submission_id);
      const existingUserId = asString(pointer.user_id);
      if (!existingId || !existingUserId) {
        throw new AppError("CONFLICT", "Idempotency key belongs to another submission.");
      }
      if (existingUserId !== input.userId) {
        throw new AppError("CONFLICT", "Idempotency key belongs to another submission.");
      }
      const existing = await tx.get(input.userId, "submissions", existingId);
      if (!existing) {
        throw new AppError("CONFLICT", "Idempotency key belongs to another submission.");
      }
      return toSubmission(existing);
    }

    const now = nowIso();
    const id = newId();
    const row: Row = {
      id,
      user_id: input.userId,
      application_id: input.applicationId,
      job_id: input.jobId,
      provider_key: input.providerKey,
      connector_id: input.connectorId,
      mode: input.mode,
      status: "queued",
      idempotency_key: input.idempotencyKey,
      approved_package_hash: input.approvedPackageHash,
      payload_snapshot: input.payloadSnapshot,
      destination_url: input.destinationUrl,
      external_submission_id: null,
      submitted_at: null,
      failure_code: null,
      failure_message: null,
      attempt_count: 0,
      next_attempt_at: null,
      legal_attestation_confirmation_count: input.legalAttestationConfirmationCount,
      created_at: now,
      updated_at: now,
    };

    tx.setGlobal("automationLocks", pointerId, {
      id: pointerId,
      kind: "submission_idempotency",
      idempotency_key: input.idempotencyKey,
      user_id: input.userId,
      submission_id: id,
      created_at: now,
      updated_at: now,
    });
    tx.set(input.userId, "submissions", id, row);
    tx.logAudit(input.userId, "submission.queued", "submission", {
      entityId: id,
      providerKey: input.providerKey,
      mode: input.mode,
      idempotencyKey: input.idempotencyKey,
    });
    return toSubmission(row);
  });
}

export async function countSubmissionsSince(
  userId: string,
  since: Date,
): Promise<number> {
  const rows = await listRows(userId, "submissions");
  const sinceMs = since.getTime();
  return rows.filter((row) => {
    const createdAt = new Date(String(row.created_at ?? 0)).getTime();
    return Number.isFinite(createdAt) && createdAt >= sinceMs;
  }).length;
}

export async function startSubmissionAttempt(
  userId: string,
  submissionId: string,
): Promise<{ submission: SubmissionRecord; attempt: SubmissionAttemptRecord }> {
  return withTransaction(async (tx) => {
    const existing = await tx.get(userId, "submissions", submissionId);
    if (
      !existing ||
      String(existing.user_id) !== userId ||
      !["queued", "failed"].includes(String(existing.status))
    ) {
      throw new AppError("CONFLICT", "Submission is not ready for an attempt.");
    }

    const now = nowIso();
    const attemptCount = Number(existing.attempt_count ?? 0) + 1;
    const submissionRow: Row = {
      ...existing,
      status: "in_progress",
      attempt_count: attemptCount,
      updated_at: now,
    };
    const submission = toSubmission(submissionRow);

    const application = await tx.get(userId, "applications", submission.applicationId);
    const attemptId = newId();
    const attemptRow: Row = {
      id: attemptId,
      user_id: userId,
      submission_id: submissionId,
      attempt_no: attemptCount,
      status: "started",
      idempotency_key: submission.idempotencyKey,
      request_summary: {
        providerKey: submission.providerKey,
        mode: submission.mode,
        attemptNo: attemptCount,
      },
      response_payload: {},
      error_code: null,
      error_message: null,
      started_at: now,
      finished_at: null,
      created_at: now,
      updated_at: now,
    };

    // Writes after reads.
    tx.set(userId, "submissions", submissionId, submissionRow);
    tx.set(userId, "submissionAttempts", attemptId, attemptRow);
    if (
      application &&
      ["approved", "submission_failed", "submission_pending"].includes(
        String(application.status),
      )
    ) {
      tx.set(userId, "applications", submission.applicationId, {
        ...application,
        status: "submission_pending",
        updated_at: now,
      });
    }
    tx.logAudit(userId, "submission.attempt_started", "submission", {
      entityId: submissionId,
      attemptNo: attemptCount,
    });

    return { submission, attempt: toAttempt(attemptRow) };
  });
}

export async function completeSubmissionAttempt(input: {
  userId: string;
  submissionId: string;
  attemptNo: number;
  status: "submitted" | "failed" | "needs_user_action" | "cancelled";
  externalSubmissionId?: string | null;
  responseMetadata?: Record<string, unknown>;
  errorCode?: string | null;
  errorMessage?: string | null;
  nextAttemptAt?: Date | null;
}): Promise<SubmissionRecord> {
  return withTransaction(async (tx) => {
    const attemptStatus =
      input.status === "failed"
        ? "failed"
        : input.status === "cancelled"
          ? "cancelled"
          : "succeeded";

    const submission = await tx.get(input.userId, "submissions", input.submissionId);
    if (!submission || String(submission.user_id) !== input.userId) {
      throw new AppError("NOT_FOUND", "Submission not found.");
    }

    const attempts = await tx.list(input.userId, "submissionAttempts", {
      where: { submission_id: input.submissionId, attempt_no: input.attemptNo },
    });
    const attempt = attempts[0];
    if (!attempt || attempt.status !== "started") {
      throw new AppError("CONFLICT", "Attempt is not active.");
    }

    const application = await tx.get(
      input.userId,
      "applications",
      String(submission.application_id),
    );
    if (!application || String(application.status) !== "submission_pending") {
      throw new AppError("CONFLICT", "Application state changed. Reload and retry.");
    }

    const applicationStatus = applicationStatusForSubmissionStatus(input.status);
    assertApplicationTransition("submission_pending", applicationStatus);
    const now = nowIso();

    const updatedAttempt: Row = {
      ...attempt,
      status: attemptStatus,
      response_payload: input.responseMetadata ?? {},
      error_code: input.errorCode ?? null,
      error_message: input.errorMessage ?? null,
      finished_at: now,
      updated_at: now,
    };

    const updatedSubmission: Row = {
      ...submission,
      status: input.status,
      external_submission_id: input.externalSubmissionId
        ? input.externalSubmissionId
        : (submission.external_submission_id ?? null),
      submitted_at:
        input.status === "submitted" ? now : (submission.submitted_at ?? null),
      failure_code:
        input.status === "failed" ? (input.errorCode ?? "UNKNOWN_ERROR") : null,
      failure_message:
        input.status === "failed" ? (input.errorMessage ?? "Submission failed.") : null,
      next_attempt_at: input.nextAttemptAt ? input.nextAttemptAt.toISOString() : null,
      updated_at: now,
    };

    const updatedApplication: Row = {
      ...application,
      status: applicationStatus,
      submitted_at:
        input.status === "submitted" ? now : (application.submitted_at ?? null),
      updated_at: now,
    };

    const eventType =
      input.status === "submitted"
        ? "submission.succeeded"
        : input.status === "failed"
          ? "submission.failed"
          : input.status === "needs_user_action"
            ? "submission.needs_user_action"
            : "submission.cancelled";

    tx.set(input.userId, "submissionAttempts", String(attempt.id), updatedAttempt);
    tx.set(input.userId, "submissions", input.submissionId, updatedSubmission);
    tx.set(
      input.userId,
      "applications",
      String(submission.application_id),
      updatedApplication,
    );
    tx.logAudit(input.userId, eventType, "submission", {
      entityId: input.submissionId,
      attemptNo: input.attemptNo,
      status: input.status,
      errorCode: input.errorCode ?? null,
      externalSubmissionId: input.externalSubmissionId ?? null,
    });

    return toSubmission(updatedSubmission);
  });
}

export async function queueSubmissionRetry(
  userId: string,
  submissionId: string,
): Promise<SubmissionRecord> {
  return withTransaction(async (tx) => {
    const existing = await tx.get(userId, "submissions", submissionId);
    if (
      !existing ||
      String(existing.user_id) !== userId ||
      existing.status !== "failed"
    ) {
      throw new AppError("CONFLICT", "Only failed submissions can be retried.");
    }

    const now = nowIso();
    const updatedSubmission: Row = {
      ...existing,
      status: "queued",
      next_attempt_at: now,
      failure_code: null,
      failure_message: null,
      updated_at: now,
    };
    const application = await tx.get(
      userId,
      "applications",
      String(existing.application_id),
    );

    tx.set(userId, "submissions", submissionId, updatedSubmission);
    if (application && application.status === "submission_failed") {
      tx.set(userId, "applications", String(existing.application_id), {
        ...application,
        status: "submission_pending",
        updated_at: now,
      });
    }
    tx.logAudit(userId, "submission.retry_queued", "submission", {
      entityId: submissionId,
      attemptCount: Number(existing.attempt_count ?? 0),
    });

    return toSubmission(updatedSubmission);
  });
}

export async function cancelSubmissionRecord(
  userId: string,
  submissionId: string,
): Promise<SubmissionRecord> {
  return withTransaction(async (tx) => {
    const existing = await tx.get(userId, "submissions", submissionId);
    if (
      !existing ||
      String(existing.user_id) !== userId ||
      !["queued", "failed", "needs_user_action"].includes(String(existing.status))
    ) {
      throw new AppError("CONFLICT", "This submission cannot be cancelled.");
    }

    const now = nowIso();
    const updatedSubmission: Row = {
      ...existing,
      status: "cancelled",
      updated_at: now,
    };
    const application = await tx.get(
      userId,
      "applications",
      String(existing.application_id),
    );

    tx.set(userId, "submissions", submissionId, updatedSubmission);
    if (
      application &&
      [
        "approved",
        "submission_pending",
        "submission_failed",
        "needs_user_action",
      ].includes(String(application.status))
    ) {
      tx.set(userId, "applications", String(existing.application_id), {
        ...application,
        status: "closed",
        updated_at: now,
      });
    }
    tx.logAudit(userId, "submission.cancelled", "submission", {
      entityId: submissionId,
      status: "cancelled",
    });

    return toSubmission(updatedSubmission);
  });
}

export async function completeAssistedSubmissionRecord(input: {
  userId: string;
  submissionId: string;
  externalReference?: string;
  note?: string;
}): Promise<SubmissionRecord> {
  return withTransaction(async (tx) => {
    const existing = await tx.get(input.userId, "submissions", input.submissionId);
    if (
      !existing ||
      String(existing.user_id) !== input.userId ||
      existing.mode !== "assisted" ||
      existing.status !== "needs_user_action"
    ) {
      throw new AppError(
        "CONFLICT",
        "Only an awaiting assisted submission can be marked complete.",
      );
    }

    const now = nowIso();
    const attemptCount = Number(existing.attempt_count ?? 0) + 1;
    const submission: Row = {
      ...existing,
      status: "submitted",
      external_submission_id: input.externalReference?.trim() || null,
      submitted_at: now,
      failure_code: null,
      failure_message: null,
      attempt_count: attemptCount,
      updated_at: now,
    };
    const application = await tx.get(
      input.userId,
      "applications",
      String(existing.application_id),
    );
    const attemptId = newId();
    const attemptRow: Row = {
      id: attemptId,
      user_id: input.userId,
      submission_id: input.submissionId,
      attempt_no: attemptCount,
      status: "succeeded",
      idempotency_key: String(existing.idempotency_key),
      request_summary: { assistedCompletion: true, note: input.note?.trim() || null },
      response_payload: { externalReference: input.externalReference?.trim() || null },
      error_code: null,
      error_message: null,
      started_at: now,
      finished_at: now,
      created_at: now,
      updated_at: now,
    };

    tx.set(input.userId, "submissions", input.submissionId, submission);
    if (application && application.status === "needs_user_action") {
      tx.set(input.userId, "applications", String(existing.application_id), {
        ...application,
        status: "submitted",
        submitted_at: now,
        updated_at: now,
      });
    }
    tx.set(input.userId, "submissionAttempts", attemptId, attemptRow);
    tx.logAudit(input.userId, "submission.succeeded", "submission", {
      entityId: input.submissionId,
      status: "submitted",
      assisted: true,
      externalReference: input.externalReference?.trim() || null,
    });

    return toSubmission(submission);
  });
}

export async function listAttempts(
  userId: string,
  submissionId: string,
): Promise<SubmissionAttemptRecord[]> {
  const rows = await listRows(userId, "submissionAttempts", {
    where: { submission_id: submissionId },
  });
  return rows
    .sort((a, b) => Number(b.attempt_no ?? 0) - Number(a.attempt_no ?? 0))
    .map(toAttempt);
}
