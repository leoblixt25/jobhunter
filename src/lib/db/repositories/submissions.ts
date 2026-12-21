import "server-only";

import { randomUUID } from "node:crypto";
import { query, transaction } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import {
  applicationStatusForSubmissionStatus,
  assertApplicationTransition,
} from "@/lib/submissions/state-machine";
import type { ApplicationStatus, SubmissionStatus } from "@/lib/submissions/types";
import type { ArtifactType, SubmissionSettingsInput } from "@/lib/validation/submission";

type Row = Record<string, unknown>;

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

const APPLICATION_SELECT = `
  SELECT a.*, j.title AS job_title, j.employer AS job_employer, j.application_url
  FROM applications a
  JOIN jobs j ON j.id = a.job_id AND j.user_id = a.user_id
`;

export async function getOrCreateApplication(input: {
  userId: string;
  jobId: string;
  baseDocumentId?: string;
  notes?: string;
}): Promise<ApplicationRecord> {
  const { rows } = await query<Row>(
    `INSERT INTO applications (id, user_id, job_id, status, base_document_id, notes)
     VALUES ($1,$2,$3,'draft',$4,$5)
     ON CONFLICT (user_id, job_id) DO UPDATE SET
       base_document_id = COALESCE(EXCLUDED.base_document_id, applications.base_document_id),
       notes = COALESCE(EXCLUDED.notes, applications.notes),
       updated_at = now()
     RETURNING *`,
    [
      randomUUID(),
      input.userId,
      input.jobId,
      input.baseDocumentId ?? null,
      input.notes?.trim() || null,
    ],
  );
  return toApplication(rows[0]);
}

export async function getApplication(
  userId: string,
  applicationId: string,
): Promise<ApplicationRecord> {
  const { rows } = await query<Row>(
    `SELECT * FROM applications WHERE id = $1 AND user_id = $2`,
    [applicationId, userId],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", "Application not found.");
  return toApplication(rows[0]);
}

export async function listApplications(userId: string): Promise<ApplicationSummary[]> {
  const { rows } = await query<Row>(
    `${APPLICATION_SELECT} WHERE a.user_id = $1 ORDER BY a.updated_at DESC`,
    [userId],
  );
  return rows.map(toApplicationSummary);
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
  return transaction(async (client) => {
    const { rows } = await client.query<Row>(
      `UPDATE applications
       SET status = $3,
           approved_package_hash = CASE WHEN $4::boolean THEN $5 ELSE approved_package_hash END,
           submitted_at = CASE WHEN $6::boolean THEN $7 ELSE submitted_at END,
           updated_at = now()
       WHERE id = $1 AND user_id = $2 AND status = ANY($8::text[])
       RETURNING *`,
      [
        input.applicationId,
        input.userId,
        input.to,
        input.approvedPackageHash !== undefined,
        input.approvedPackageHash ?? null,
        input.submittedAt !== undefined,
        input.submittedAt ?? null,
        fromStates,
      ],
    );
    if (!rows[0]) {
      throw new AppError("CONFLICT", "Application state changed. Reload and retry.");
    }
    if (input.auditEvent) {
      await client.query(
        `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id, payload)
         VALUES ($1,$2,'application',$3,$4::jsonb)`,
        [
          input.userId,
          input.auditEvent,
          input.applicationId,
          JSON.stringify(input.auditPayload ?? { from: input.from, to: input.to }),
        ],
      );
    }
    return toApplication(rows[0]);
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
  return transaction(async (client) => {
    const existing = await client.query<Row>(
      `SELECT * FROM application_artifacts
       WHERE user_id = $1 AND application_id = $2 AND artifact_type = $3
         AND source_id = $4 AND version = $5
       FOR UPDATE`,
      [
        input.userId,
        input.applicationId,
        input.artifactType,
        input.sourceId,
        input.version,
      ],
    );
    const row = existing.rows[0];
    if (row) {
      if (String(row.content_hash) !== input.contentHash) {
        throw new AppError(
          "CONFLICT",
          "An approved artifact version cannot be changed. Create a new version instead.",
        );
      }
      if (row.status === "approved") return toArtifact(row);
      const { rows } = await client.query<Row>(
        `UPDATE application_artifacts SET updated_at = now() WHERE id = $1 RETURNING *`,
        [row.id],
      );
      return toArtifact(rows[0]);
    }

    const { rows } = await client.query<Row>(
      `INSERT INTO application_artifacts (
         id, user_id, application_id, artifact_type, source_id, version,
         content_hash, storage_ref, metadata
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)
       RETURNING *`,
      [
        randomUUID(),
        input.userId,
        input.applicationId,
        input.artifactType,
        input.sourceId,
        input.version,
        input.contentHash,
        input.storageRef ?? null,
        JSON.stringify(input.metadata ?? {}),
      ],
    );
    await client.query(
      `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id, payload)
       VALUES ($1,'application.artifact_created','application_artifact',$2,$3::jsonb)`,
      [
        input.userId,
        rows[0].id,
        JSON.stringify({ artifactType: input.artifactType, version: input.version }),
      ],
    );
    return toArtifact(rows[0]);
  });
}

export async function listArtifacts(
  userId: string,
  applicationId: string,
  status?: ApplicationArtifactRecord["status"],
): Promise<ApplicationArtifactRecord[]> {
  const { rows } = await query<Row>(
    `SELECT * FROM application_artifacts
      WHERE user_id = $1 AND application_id = $2 AND ($3::text IS NULL OR status = $3)
      ORDER BY artifact_type, version DESC`,
    [userId, applicationId, status ?? null],
  );
  return rows.map(toArtifact);
}

export async function approveArtifacts(input: {
  userId: string;
  applicationId: string;
  artifactIds: string[];
  packageHash: string;
}): Promise<ApplicationArtifactRecord[]> {
  return transaction(async (client) => {
    const { rows } = await client.query<Row>(
      `UPDATE application_artifacts
       SET status = 'approved', approved_at = now(), updated_at = now()
       WHERE user_id = $1 AND application_id = $2 AND id = ANY($3::uuid[])
       RETURNING *`,
      [input.userId, input.applicationId, input.artifactIds],
    );
    if (rows.length !== input.artifactIds.length) {
      throw new AppError("NOT_FOUND", "An artifact could not be approved.");
    }
    await client.query(
      `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id, payload)
       VALUES ($1,'application.artifacts_approved','application',$2,$3::jsonb)`,
      [
        input.userId,
        input.applicationId,
        JSON.stringify({ count: rows.length, packageHash: input.packageHash }),
      ],
    );
    return rows.map(toArtifact);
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
  return transaction(async (client) => {
    const { rows } = await client.query<Row>(
      `INSERT INTO application_approvals (
         id, user_id, application_id, approval_type, artifact_hash, package_hash,
         auto_approval, legal_attestation_confirmed_at, legal_attestation_hash, notes
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING *`,
      [
        randomUUID(),
        input.userId,
        input.applicationId,
        input.approvalType,
        input.artifactHash,
        input.packageHash,
        input.autoApproval ?? false,
        input.legalAttestationConfirmedAt ?? null,
        input.legalAttestationHash ?? null,
        input.notes?.trim() || null,
      ],
    );
    await client.query(
      `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id, payload)
       VALUES ($1,'application.approved','application',$2,$3::jsonb)`,
      [
        input.userId,
        input.applicationId,
        JSON.stringify({
          approvalType: input.approvalType,
          packageHash: input.packageHash,
          autoApproval: input.autoApproval ?? false,
        }),
      ],
    );
    return toApproval(rows[0]);
  });
}

export async function getLatestApproval(input: {
  userId: string;
  applicationId: string;
  approvalType: ApplicationApprovalRecord["approvalType"];
  packageHash?: string;
}): Promise<ApplicationApprovalRecord | null> {
  const { rows } = await query<Row>(
    `SELECT * FROM application_approvals
      WHERE user_id = $1 AND application_id = $2 AND approval_type = $3
        AND ($4::text IS NULL OR package_hash = $4)
      ORDER BY created_at DESC LIMIT 1`,
    [input.userId, input.applicationId, input.approvalType, input.packageHash ?? null],
  );
  return rows[0] ? toApproval(rows[0]) : null;
}

export async function getSubmissionSettings(
  userId: string,
): Promise<SubmissionSettingsRecord> {
  const { rows } = await query<Row>(
    `SELECT user_id, approval_mode, auto_submit_enabled,
            auto_submit_requires_individual_confirmation, auto_submit_max_per_day,
            default_cv_document_id
     FROM user_preferences WHERE user_id = $1`,
    [userId],
  );
  if (!rows[0]) {
    return {
      userId,
      approvalMode: "manual",
      autoSubmitEnabled: false,
      autoSubmitRequiresIndividualConfirmation: true,
      autoSubmitMaxPerDay: 0,
      defaultCvDocumentId: null,
    };
  }
  return toSettings(rows[0]);
}

export async function updateSubmissionSettings(
  userId: string,
  input: SubmissionSettingsInput,
): Promise<SubmissionSettingsRecord> {
  return transaction(async (client) => {
    const { rows } = await client.query<Row>(
      `UPDATE user_preferences SET
         approval_mode = $2, auto_submit_enabled = $3,
         auto_submit_requires_individual_confirmation = $4,
         auto_submit_max_per_day = $5, updated_at = now()
       WHERE user_id = $1
       RETURNING user_id, approval_mode, auto_submit_enabled,
                 auto_submit_requires_individual_confirmation,
                 auto_submit_max_per_day, default_cv_document_id`,
      [
        userId,
        input.approvalMode,
        input.autoSubmitEnabled,
        input.autoSubmitRequiresIndividualConfirmation,
        input.autoSubmitMaxPerDay,
      ],
    );
    if (!rows[0]) throw new AppError("NOT_FOUND", "Preferences not found.");
    await client.query(
      `INSERT INTO audit_events (user_id, event_type, entity_type, payload)
       VALUES ($1,'submission_settings.updated','user_preferences',$2::jsonb)`,
      [
        userId,
        JSON.stringify({
          approvalMode: input.approvalMode,
          autoSubmitEnabled: input.autoSubmitEnabled,
          autoSubmitMaxPerDay: input.autoSubmitMaxPerDay,
        }),
      ],
    );
    return toSettings(rows[0]);
  });
}

export async function findSubmissionByIdempotencyKey(
  idempotencyKey: string,
): Promise<SubmissionRecord | null> {
  const { rows } = await query<Row>(
    `SELECT * FROM submissions WHERE idempotency_key = $1`,
    [idempotencyKey],
  );
  return rows[0] ? toSubmission(rows[0]) : null;
}

export async function getSubmission(
  userId: string,
  submissionId: string,
): Promise<SubmissionRecord> {
  const { rows } = await query<Row>(
    `SELECT * FROM submissions WHERE id = $1 AND user_id = $2`,
    [submissionId, userId],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", "Submission not found.");
  return toSubmission(rows[0]);
}

export async function listSubmissions(
  userId: string,
  applicationId?: string,
): Promise<SubmissionRecord[]> {
  const { rows } = await query<Row>(
    `SELECT * FROM submissions
      WHERE user_id = $1 AND ($2::uuid IS NULL OR application_id = $2)
      ORDER BY created_at DESC`,
    [userId, applicationId ?? null],
  );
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
  return transaction(async (client) => {
    const { rows } = await client.query<Row>(
      `INSERT INTO submissions (
         id, user_id, application_id, job_id, provider_key, connector_id, mode,
         status, idempotency_key, approved_package_hash, payload_snapshot,
         destination_url, legal_attestation_confirmation_count
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,'queued',$8,$9,$10::jsonb,$11,$12)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING *`,
      [
        randomUUID(),
        input.userId,
        input.applicationId,
        input.jobId,
        input.providerKey,
        input.connectorId,
        input.mode,
        input.idempotencyKey,
        input.approvedPackageHash,
        JSON.stringify(input.payloadSnapshot),
        input.destinationUrl,
        input.legalAttestationConfirmationCount,
      ],
    );
    if (rows[0]) {
      await client.query(
        `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id, payload)
         VALUES ($1,'submission.queued','submission',$2,$3::jsonb)`,
        [
          input.userId,
          rows[0].id,
          JSON.stringify({
            providerKey: input.providerKey,
            mode: input.mode,
            idempotencyKey: input.idempotencyKey,
          }),
        ],
      );
      return toSubmission(rows[0]);
    }

    const existingResult = await client.query<Row>(
      `SELECT * FROM submissions WHERE idempotency_key = $1`,
      [input.idempotencyKey],
    );
    const existing = existingResult.rows[0] ? toSubmission(existingResult.rows[0]) : null;
    if (!existing || existing.userId !== input.userId) {
      throw new AppError("CONFLICT", "Idempotency key belongs to another submission.");
    }
    return existing;
  });
}

export async function countSubmissionsSince(
  userId: string,
  since: Date,
): Promise<number> {
  const { rows } = await query<Row>(
    `SELECT count(*)::int AS count FROM submissions WHERE user_id = $1 AND created_at >= $2`,
    [userId, since],
  );
  return Number(rows[0]?.count ?? 0);
}

export async function startSubmissionAttempt(
  userId: string,
  submissionId: string,
): Promise<{ submission: SubmissionRecord; attempt: SubmissionAttemptRecord }> {
  return transaction(async (client) => {
    const { rows } = await client.query<Row>(
      `UPDATE submissions
       SET status = 'in_progress', attempt_count = attempt_count + 1, updated_at = now()
       WHERE id = $1 AND user_id = $2 AND status IN ('queued','failed')
       RETURNING *`,
      [submissionId, userId],
    );
    if (!rows[0]) {
      throw new AppError("CONFLICT", "Submission is not ready for an attempt.");
    }
    const submission = toSubmission(rows[0]);
    const attemptRow = await client.query<Row>(
      `INSERT INTO submission_attempts (
         id, user_id, submission_id, attempt_no, status, idempotency_key, request_summary
       ) VALUES ($1,$2,$3,$4,'started',$5,$6::jsonb)
       RETURNING *`,
      [
        randomUUID(),
        userId,
        submissionId,
        submission.attemptCount,
        submission.idempotencyKey,
        JSON.stringify({
          providerKey: submission.providerKey,
          mode: submission.mode,
          attemptNo: submission.attemptCount,
        }),
      ],
    );
    await client.query(
      `UPDATE applications
       SET status = 'submission_pending', updated_at = now()
       WHERE id = $1 AND user_id = $2
         AND status IN ('approved','submission_failed','submission_pending')`,
      [submission.applicationId, userId],
    );
    await client.query(
      `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id, payload)
       VALUES ($1,'submission.attempt_started','submission',$2,$3::jsonb)`,
      [userId, submissionId, JSON.stringify({ attemptNo: submission.attemptCount })],
    );
    return { submission, attempt: toAttempt(attemptRow.rows[0]) };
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
  return transaction(async (client) => {
    const attemptStatus =
      input.status === "failed"
        ? "failed"
        : input.status === "cancelled"
          ? "cancelled"
          : "succeeded";
    const attemptResult = await client.query<Row>(
      `UPDATE submission_attempts
       SET status = $4, response_payload = $5::jsonb, error_code = $6,
           error_message = $7, finished_at = now()
       WHERE user_id = $1 AND submission_id = $2 AND attempt_no = $3
         AND status = 'started'
       RETURNING *`,
      [
        input.userId,
        input.submissionId,
        input.attemptNo,
        attemptStatus,
        JSON.stringify(input.responseMetadata ?? {}),
        input.errorCode ?? null,
        input.errorMessage ?? null,
      ],
    );
    if (!attemptResult.rows[0]) {
      throw new AppError("CONFLICT", "Attempt is not active.");
    }

    const submissionResult = await client.query<Row>(
      `UPDATE submissions
       SET status = $3,
           external_submission_id = CASE WHEN $4::boolean THEN $5 ELSE external_submission_id END,
           submitted_at = CASE WHEN $6::boolean THEN now() ELSE submitted_at END,
           failure_code = $7, failure_message = $8,
            next_attempt_at = $9, updated_at = now()
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [
        input.submissionId,
        input.userId,
        input.status,
        Boolean(input.externalSubmissionId),
        input.externalSubmissionId ?? null,
        input.status === "submitted",
        input.status === "failed" ? (input.errorCode ?? "UNKNOWN_ERROR") : null,
        input.status === "failed" ? (input.errorMessage ?? "Submission failed.") : null,
        input.nextAttemptAt ?? null,
      ],
    );
    if (!submissionResult.rows[0]) {
      throw new AppError("NOT_FOUND", "Submission not found.");
    }
    const submission = toSubmission(submissionResult.rows[0]);
    const applicationStatus = applicationStatusForSubmissionStatus(input.status);
    assertApplicationTransition("submission_pending", applicationStatus);

    const applicationResult = await client.query<Row>(
      `UPDATE applications
       SET status = $3,
           submitted_at = CASE WHEN $4::boolean THEN now() ELSE submitted_at END,
           updated_at = now()
       WHERE id = $1 AND user_id = $2 AND status = 'submission_pending'
       RETURNING *`,
      [
        submission.applicationId,
        input.userId,
        applicationStatus,
        input.status === "submitted",
      ],
    );
    if (!applicationResult.rows[0]) {
      throw new AppError("CONFLICT", "Application state changed. Reload and retry.");
    }

    const eventType =
      input.status === "submitted"
        ? "submission.succeeded"
        : input.status === "failed"
          ? "submission.failed"
          : input.status === "needs_user_action"
            ? "submission.needs_user_action"
            : "submission.cancelled";
    await client.query(
      `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id, payload)
       VALUES ($1,$2,'submission',$3,$4::jsonb)`,
      [
        input.userId,
        eventType,
        input.submissionId,
        JSON.stringify({
          attemptNo: input.attemptNo,
          status: input.status,
          errorCode: input.errorCode ?? null,
          externalSubmissionId: input.externalSubmissionId ?? null,
        }),
      ],
    );
    return submission;
  });
}

export async function queueSubmissionRetry(
  userId: string,
  submissionId: string,
): Promise<SubmissionRecord> {
  return transaction(async (client) => {
    const { rows } = await client.query<Row>(
      `UPDATE submissions
       SET status = 'queued', next_attempt_at = now(), failure_code = NULL,
           failure_message = NULL, updated_at = now()
       WHERE id = $1 AND user_id = $2 AND status = 'failed'
       RETURNING *`,
      [submissionId, userId],
    );
    if (!rows[0])
      throw new AppError("CONFLICT", "Only failed submissions can be retried.");
    const submission = toSubmission(rows[0]);
    await client.query(
      `UPDATE applications
       SET status = 'submission_pending', updated_at = now()
       WHERE id = $1 AND user_id = $2 AND status = 'submission_failed'`,
      [submission.applicationId, userId],
    );
    await client.query(
      `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id, payload)
       VALUES ($1,'submission.retry_queued','submission',$2,$3::jsonb)`,
      [userId, submissionId, JSON.stringify({ attemptCount: submission.attemptCount })],
    );
    return submission;
  });
}

export async function cancelSubmissionRecord(
  userId: string,
  submissionId: string,
): Promise<SubmissionRecord> {
  return transaction(async (client) => {
    const { rows } = await client.query<Row>(
      `UPDATE submissions SET status = 'cancelled', updated_at = now()
       WHERE id = $1 AND user_id = $2
         AND status IN ('queued','failed','needs_user_action')
       RETURNING *`,
      [submissionId, userId],
    );
    if (!rows[0]) throw new AppError("CONFLICT", "This submission cannot be cancelled.");
    const submission = toSubmission(rows[0]);
    await client.query(
      `UPDATE applications SET status = 'closed', updated_at = now()
       WHERE id = $1 AND user_id = $2
         AND status IN ('approved','submission_pending','submission_failed','needs_user_action')`,
      [submission.applicationId, userId],
    );
    await client.query(
      `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id, payload)
       VALUES ($1,'submission.cancelled','submission',$2,$3::jsonb)`,
      [userId, submissionId, JSON.stringify({ status: "cancelled" })],
    );
    return submission;
  });
}

export async function completeAssistedSubmissionRecord(input: {
  userId: string;
  submissionId: string;
  externalReference?: string;
  note?: string;
}): Promise<SubmissionRecord> {
  return transaction(async (client) => {
    const { rows } = await client.query<Row>(
      `UPDATE submissions
       SET status = 'submitted', external_submission_id = $3,
           submitted_at = now(), failure_code = NULL, failure_message = NULL,
           attempt_count = attempt_count + 1, updated_at = now()
       WHERE id = $1 AND user_id = $2 AND mode = 'assisted'
         AND status = 'needs_user_action'
       RETURNING *`,
      [input.submissionId, input.userId, input.externalReference?.trim() || null],
    );
    if (!rows[0]) {
      throw new AppError(
        "CONFLICT",
        "Only an awaiting assisted submission can be marked complete.",
      );
    }
    const submission = toSubmission(rows[0]);
    await client.query(
      `UPDATE applications
       SET status = 'submitted', submitted_at = now(), updated_at = now()
       WHERE id = $1 AND user_id = $2 AND status = 'needs_user_action'`,
      [submission.applicationId, input.userId],
    );
    await client.query(
      `INSERT INTO submission_attempts (
         id, user_id, submission_id, attempt_no, status, idempotency_key,
         request_summary, response_payload, finished_at
       ) VALUES ($1,$2,$3,$4,'succeeded',$5,$6::jsonb,$7::jsonb,now())`,
      [
        randomUUID(),
        input.userId,
        input.submissionId,
        submission.attemptCount,
        submission.idempotencyKey,
        JSON.stringify({ assistedCompletion: true, note: input.note?.trim() || null }),
        JSON.stringify({ externalReference: input.externalReference?.trim() || null }),
      ],
    );
    await client.query(
      `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id, payload)
       VALUES ($1,'submission.succeeded','submission',$2,$3::jsonb)`,
      [
        input.userId,
        input.submissionId,
        JSON.stringify({
          status: "submitted",
          assisted: true,
          externalReference: input.externalReference?.trim() || null,
        }),
      ],
    );
    return submission;
  });
}

export async function listAttempts(
  userId: string,
  submissionId: string,
): Promise<SubmissionAttemptRecord[]> {
  const { rows } = await query<Row>(
    `SELECT * FROM submission_attempts
      WHERE user_id = $1 AND submission_id = $2 ORDER BY attempt_no DESC`,
    [userId, submissionId],
  );
  return rows.map(toAttempt);
}
