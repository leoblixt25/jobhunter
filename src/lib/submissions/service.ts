import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { getServerEnv } from "@/env";
import { AppError } from "@/lib/errors";
import {
  buildPackageSnapshot,
  prepareApplicationPackage,
  validatePackageSnapshot,
} from "@/lib/submissions/package";
import { getSubmissionProvider } from "@/lib/submissions/registry";
import {
  canRetrySubmission,
  displayState,
  nextRetryDelayMs,
} from "@/lib/submissions/state-machine";
import type {
  ApplicationStatus,
  DisplayState,
  PackageSnapshot,
  SubmissionRequest,
  SubmissionResult,
} from "@/lib/submissions/types";
import type {
  ApplicationArtifactRecord,
  ApplicationRecord,
  ApplicationSummary,
  SubmissionAttemptRecord,
  SubmissionRecord,
  SubmissionSettingsRecord,
} from "@/lib/db/repositories/submissions";
import {
  approveArtifacts,
  cancelSubmissionRecord,
  completeAssistedSubmissionRecord,
  completeSubmissionAttempt,
  countSubmissionsSince,
  createApproval,
  createSubmissionRecord,
  findSubmissionByIdempotencyKey,
  getApplication,
  getLatestApproval,
  getSubmission,
  getSubmissionSettings,
  listApplications,
  listArtifacts,
  listAttempts,
  listSubmissions,
  queueSubmissionRetry,
  startSubmissionAttempt,
  updateApplicationStatus,
  updateSubmissionSettings,
} from "@/lib/db/repositories/submissions";
import {
  approvePackageSchema,
  completeAssistedSubmissionSchema,
  createSubmissionSchema,
  prepareApplicationSchema,
  submissionSettingsSchema,
  type CompleteAssistedSubmissionInput,
  type CreateSubmissionInput,
} from "@/lib/validation/submission";

type SubmissionView = {
  submission: SubmissionRecord;
  state: DisplayState;
  attempts: SubmissionAttemptRecord[];
  canRetry: boolean;
  canCancel: boolean;
  requiresUserAction: boolean;
  nextAction: string;
};

export type ApplicationDetail = {
  application: ApplicationRecord;
  state: DisplayState;
  snapshot: PackageSnapshot;
  artifacts: ApplicationArtifactRecord[];
  submissions: SubmissionView[];
  settings: SubmissionSettingsRecord;
};

function sha256(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function makeIdempotencyKey(
  applicationId: string,
  packageHash: string,
  connectorId: string,
): string {
  return `submission:${applicationId}:${packageHash}:${connectorId}`;
}

function buildRequest(input: {
  submission: SubmissionRecord;
  snapshot: PackageSnapshot;
  timeoutMs: number;
}): SubmissionRequest {
  return {
    submissionId: input.submission.id,
    userId: input.submission.userId,
    applicationId: input.submission.applicationId,
    jobId: input.submission.jobId,
    idempotencyKey: input.submission.idempotencyKey,
    approvedPackageHash: input.submission.approvedPackageHash,
    mode: input.submission.mode,
    destinationUrl: input.snapshot.destinationUrl,
    artifacts: input.snapshot.artifacts,
    legalAttestations: input.snapshot.legalAttestations,
    payloadSnapshot: input.snapshot,
    timeoutMs: input.timeoutMs,
  };
}

function nextActionFor(submission: SubmissionRecord): string {
  switch (submission.status) {
    case "queued":
      return "Submission is queued. Do not resend the application.";
    case "in_progress":
      return "Submission is in progress. Do not resend the application.";
    case "submitted":
      return submission.mode === "assisted"
        ? "You confirmed this assisted submission was completed on the destination site."
        : "Submission was confirmed by the provider. No further action is required.";
    case "failed":
      return submission.failureCode
        ? `Submission failed (${submission.failureCode}). Review the attempt history before retrying.`
        : "Submission failed. Review the attempt history before retrying.";
    case "needs_user_action":
      return submission.mode === "assisted"
        ? "JobHunter did not submit this application. Submit the prepared package on the destination site yourself, then mark it complete."
        : "A manual check is required before this submission can continue.";
    case "cancelled":
      return "Submission was cancelled and will not be retried.";
  }
}

async function toSubmissionView(
  userId: string,
  submission: SubmissionRecord,
): Promise<SubmissionView> {
  const attempts = await listAttempts(userId, submission.id);
  const env = getServerEnv();
  return {
    submission,
    state: displayState("submission_pending", submission.status),
    attempts,
    canRetry: canRetrySubmission({
      status: submission.status,
      attemptCount: submission.attemptCount,
      maxAttempts: env.SUBMISSION_MAX_ATTEMPTS,
      errorCode: submission.failureCode,
    }),
    canCancel: ["queued", "failed", "needs_user_action"].includes(submission.status),
    requiresUserAction: submission.status === "needs_user_action",
    nextAction: nextActionFor(submission),
  };
}

export async function prepareApplication(
  userId: string,
  input: unknown,
): Promise<{ application: ApplicationRecord; snapshot: PackageSnapshot }> {
  const parsed = prepareApplicationSchema.parse(input);
  const result = await prepareApplicationPackage(userId, parsed);
  return { application: result.application, snapshot: result.snapshot };
}

export async function getApplicationSnapshot(
  userId: string,
  applicationId: string,
): Promise<{ application: ApplicationRecord; snapshot: PackageSnapshot }> {
  const application = await getApplication(userId, applicationId);
  return { application, snapshot: await buildPackageSnapshot(userId, application) };
}

export async function listApplicationViews(
  userId: string,
): Promise<Array<ApplicationSummary & { state: DisplayState }>> {
  const applications = await listApplications(userId);
  return Promise.all(
    applications.map(async (application) => {
      const submissions = await listSubmissions(userId, application.id);
      return {
        ...application,
        state: displayState(application.status, submissions[0]?.status ?? null),
      };
    }),
  );
}

export async function getApplicationDetail(
  userId: string,
  applicationId: string,
): Promise<ApplicationDetail> {
  const [application, settings] = await Promise.all([
    getApplication(userId, applicationId),
    getSubmissionSettings(userId),
  ]);
  const [snapshot, artifacts, submissions] = await Promise.all([
    buildPackageSnapshot(userId, application),
    listArtifacts(userId, applicationId),
    listSubmissions(userId, applicationId),
  ]);
  const submissionViews = await Promise.all(
    submissions.map((submission) => toSubmissionView(userId, submission)),
  );
  return {
    application,
    state: displayState(application.status, submissions[0]?.status ?? null),
    snapshot,
    artifacts,
    submissions: submissionViews,
    settings,
  };
}

export async function approveApplicationPackage(
  userId: string,
  applicationId: string,
  input: unknown,
): Promise<ApplicationRecord> {
  const parsed = approvePackageSchema.parse(input);
  const application = await getApplication(userId, applicationId);
  if (
    application.status !== "ready_for_review" &&
    application.status !== "needs_user_action"
  ) {
    throw new AppError("CONFLICT", "Only a package awaiting review can be approved.");
  }

  const snapshot = await buildPackageSnapshot(userId, application);
  const validation = validatePackageSnapshot(snapshot);
  if (!validation.ok) {
    throw new AppError("PRECONDITION_FAILED", validation.errors.join(" "));
  }

  const allArtifacts = await listArtifacts(userId, applicationId);
  const currentKeys = new Set(
    snapshot.artifacts.map(
      (artifact) =>
        `${artifact.artifactType}|${artifact.sourceId}|${artifact.version}|${artifact.contentHash}`,
    ),
  );
  const artifactIds = allArtifacts
    .filter((artifact) => artifact.status === "draft")
    .filter((artifact) => {
      if (artifact.artifactType === "package") {
        return artifact.contentHash === snapshot.packageHash;
      }
      return currentKeys.has(
        `${artifact.artifactType}|${artifact.sourceId}|${artifact.version}|${artifact.contentHash}`,
      );
    })
    .map((artifact) => artifact.id);

  if (artifactIds.length === 0) {
    throw new AppError("PRECONDITION_FAILED", "No current package artifacts to approve.");
  }

  await approveArtifacts({
    userId,
    applicationId,
    artifactIds,
    packageHash: snapshot.packageHash,
  });
  await createApproval({
    userId,
    applicationId,
    approvalType: "draft_package",
    artifactHash: sha256(snapshot.artifacts),
    packageHash: snapshot.packageHash,
    notes: parsed.notes,
  });

  return updateApplicationStatus({
    userId,
    applicationId,
    from: application.status,
    to: "approved",
    approvedPackageHash: snapshot.packageHash,
    auditEvent: "application.package_approved",
    auditPayload: { packageHash: snapshot.packageHash },
  });
}

type SubmissionReadiness = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  application: ApplicationRecord;
  snapshot: PackageSnapshot;
  settings: SubmissionSettingsRecord;
  providerKey: string;
  idempotencyKey: string;
  request: SubmissionRequest;
};

export async function validateSubmissionReadiness(
  userId: string,
  applicationId: string,
  input: CreateSubmissionInput,
): Promise<SubmissionReadiness> {
  const parsed = createSubmissionSchema.parse(input);
  const [application, settings] = await Promise.all([
    getApplication(userId, applicationId),
    getSubmissionSettings(userId),
  ]);
  const snapshot = await buildPackageSnapshot(userId, application);
  const packageValidation = validatePackageSnapshot(snapshot);
  const errors = [...packageValidation.errors];
  const warnings = [...packageValidation.warnings];

  if (application.status !== "approved") {
    errors.push("Approve the current package before submitting.");
  }
  if (application.approvedPackageHash !== snapshot.packageHash) {
    errors.push("The package changed after approval. Re-approve it before submitting.");
  }
  const approval = await getLatestApproval({
    userId,
    applicationId,
    approvalType: "draft_package",
    packageHash: snapshot.packageHash,
  });
  if (!approval) {
    errors.push("No approval exists for the current package version.");
  }

  if (parsed.mode === "authorized_api") {
    if (!settings.autoSubmitEnabled || settings.approvalMode !== "confirmed_auto") {
      errors.push("Direct submission is disabled in your submission settings.");
    }
  }

  const confirmed = new Set(
    parsed.legalAttestationConfirmations.map((item) => item.answerId),
  );
  for (const attestation of snapshot.legalAttestations) {
    if (!confirmed.has(attestation.answerId)) {
      errors.push(
        `Confirm the legal or work-authorisation answer: ${attestation.questionText}`,
      );
    }
  }

  const providerKey =
    parsed.providerKey ??
    (parsed.mode === "assisted" ? "assisted" : getServerEnv().SUBMISSION_PROVIDER);
  const provider = getSubmissionProvider(providerKey);
  if (parsed.mode === "assisted" && provider.mode !== "assisted") {
    errors.push("Assisted mode requires the assisted submission provider.");
  }
  if (parsed.mode === "authorized_api" && provider.mode !== "authorized_api") {
    errors.push("Authorized API mode requires an authorized connector.");
  }
  if (parsed.mode === "authorized_api" && !provider.available) {
    errors.push("The selected authorized connector is not available.");
  }
  const connectorId = provider.key;
  const idempotencyKey = makeIdempotencyKey(
    applicationId,
    snapshot.packageHash,
    connectorId,
  );
  const request = buildRequest({
    submission: {
      id: randomUUID(),
      userId,
      applicationId,
      jobId: application.jobId,
      providerKey: provider.key,
      connectorId: null,
      mode: parsed.mode,
      status: "queued",
      idempotencyKey,
      approvedPackageHash: snapshot.packageHash,
      payloadSnapshot: {},
      destinationUrl: snapshot.destinationUrl,
      externalSubmissionId: null,
      submittedAt: null,
      failureCode: null,
      failureMessage: null,
      attemptCount: 0,
      nextAttemptAt: null,
      legalAttestationConfirmationCount: parsed.legalAttestationConfirmations.length,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    snapshot,
    timeoutMs: getServerEnv().SUBMISSION_TIMEOUT_MS,
  });
  const providerValidation = await provider.validate(request);
  errors.push(...providerValidation.errors);
  warnings.push(...providerValidation.warnings);

  return {
    ok: errors.length === 0,
    errors: [...new Set(errors)],
    warnings: [...new Set(warnings)],
    application,
    snapshot,
    settings,
    providerKey: provider.key,
    idempotencyKey,
    request,
  };
}

export async function createSubmission(
  userId: string,
  applicationId: string,
  input: unknown,
): Promise<SubmissionView> {
  const parsed = createSubmissionSchema.parse(input);
  const readiness = await validateSubmissionReadiness(userId, applicationId, parsed);
  if (!readiness.ok) {
    throw new AppError("PRECONDITION_FAILED", readiness.errors.join(" "));
  }

  const env = getServerEnv();
  if (env.SUBMISSION_RATE_LIMIT_PER_USER_PER_HOUR > 0) {
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const recent = await countSubmissionsSince(userId, since);
    if (recent >= env.SUBMISSION_RATE_LIMIT_PER_USER_PER_HOUR) {
      throw new AppError(
        "PRECONDITION_FAILED",
        "Hourly submission limit reached. Try again later.",
      );
    }
  }
  // Provider/minute throttling is enforced by the worker/queue layer (Phase 9).
  // The in-process HTTP limiter is request-scoped and not suitable for cross-instance
  // submission throttling; keeping enforcement in DB-backed workers avoids false safety.

  const existing = await findSubmissionByIdempotencyKey(readiness.idempotencyKey);
  if (existing) {
    if (existing.userId !== userId) {
      throw new AppError("FORBIDDEN", "You do not have access to this submission.");
    }
    return toSubmissionView(userId, existing);
  }

  const submission = await createSubmissionRecord({
    userId,
    applicationId,
    jobId: readiness.application.jobId,
    providerKey: readiness.providerKey,
    connectorId: null,
    mode: parsed.mode,
    idempotencyKey: readiness.idempotencyKey,
    approvedPackageHash: readiness.snapshot.packageHash,
    payloadSnapshot: readiness.snapshot as unknown as Record<string, unknown>,
    destinationUrl: readiness.snapshot.destinationUrl,
    legalAttestationConfirmationCount: parsed.legalAttestationConfirmations.length,
  });

  for (const confirmation of parsed.legalAttestationConfirmations) {
    const attestation = readiness.snapshot.legalAttestations.find(
      (item) => item.answerId === confirmation.answerId,
    );
    if (!attestation) continue;
    await createApproval({
      userId,
      applicationId,
      approvalType: "legal_attestation",
      artifactHash: sha256(attestation.answerText),
      packageHash: readiness.snapshot.packageHash,
      legalAttestationConfirmedAt: new Date(),
      legalAttestationHash: sha256(attestation.answerText),
    });
  }
  await createApproval({
    userId,
    applicationId,
    approvalType: "submission",
    artifactHash: sha256(readiness.snapshot.artifacts),
    packageHash: readiness.snapshot.packageHash,
    autoApproval: readiness.settings.autoSubmitEnabled,
  });

  await updateApplicationStatus({
    userId,
    applicationId,
    from: ["approved", "submission_pending"],
    to: "submission_pending",
    auditEvent: "submission.approved",
    auditPayload: {
      providerKey: readiness.providerKey,
      idempotencyKey: readiness.idempotencyKey,
    },
  });

  const executed = await executeSubmission(userId, submission.id);
  return toSubmissionView(userId, executed);
}

export async function executeSubmission(
  userId: string,
  submissionId: string,
): Promise<SubmissionRecord> {
  const env = getServerEnv();
  const submission = await getSubmission(userId, submissionId);
  if (submission.status === "submitted" || submission.status === "cancelled") {
    return submission;
  }
  if (submission.status === "needs_user_action") return submission;
  if (
    submission.status === "failed" &&
    !canRetrySubmission({
      status: submission.status,
      attemptCount: submission.attemptCount,
      maxAttempts: env.SUBMISSION_MAX_ATTEMPTS,
      errorCode: submission.failureCode,
    })
  ) {
    throw new AppError("CONFLICT", "This failure is not retryable.");
  }

  const application = await getApplication(userId, submission.applicationId);
  const snapshot = await buildPackageSnapshot(userId, application);
  if (snapshot.packageHash !== submission.approvedPackageHash) {
    throw new AppError(
      "PRECONDITION_FAILED",
      "The approved package changed. Re-approve before submitting.",
    );
  }

  const provider = getSubmissionProvider(submission.providerKey);
  const request = buildRequest({
    submission,
    snapshot,
    timeoutMs: env.SUBMISSION_TIMEOUT_MS,
  });

  // No provider status reconciliation without an active attempt record. Real connectors
  // can add a dedicated reconciliation path; for now we never fabricate submission success.

  const { attempt } = await startSubmissionAttempt(userId, submissionId);
  const validation = await provider.validate(request);
  if (!validation.ok) {
    return completeSubmissionAttempt({
      userId,
      submissionId,
      attemptNo: attempt.attemptNo,
      status: "failed",
      errorCode: "VALIDATION_ERROR",
      errorMessage: validation.errors.join(" "),
      responseMetadata: { warnings: validation.warnings },
    });
  }

  let result: SubmissionResult;
  try {
    result = await provider.submit(request);
  } catch (error) {
    const code =
      error instanceof AppError && error.code === "PRECONDITION_FAILED"
        ? "NOT_CONFIGURED"
        : "UPSTREAM_ERROR";
    return completeSubmissionAttempt({
      userId,
      submissionId,
      attemptNo: attempt.attemptNo,
      status: "failed",
      errorCode: code,
      errorMessage:
        error instanceof Error ? error.message : "Submission provider failed.",
      responseMetadata: {},
      nextAttemptAt: new Date(
        Date.now() +
          nextRetryDelayMs({
            attemptNo: attempt.attemptNo,
            baseMs: env.SUBMISSION_RETRY_BASE_MS,
            maxMs: env.SUBMISSION_RETRY_MAX_MS,
          }),
      ),
    });
  }

  if (result.status === "submitted") {
    return completeSubmissionAttempt({
      userId,
      submissionId,
      attemptNo: attempt.attemptNo,
      status: "submitted",
      externalSubmissionId: result.externalSubmissionId ?? null,
      responseMetadata: result.responseMetadata,
    });
  }

  if (result.status === "needs_user_action" || result.requiresUserAction) {
    return completeSubmissionAttempt({
      userId,
      submissionId,
      attemptNo: attempt.attemptNo,
      status: "needs_user_action",
      responseMetadata: result.responseMetadata,
      errorCode: result.errorCode ?? null,
      errorMessage:
        result.errorMessage ??
        (result.requiresUserAction
          ? "Manual confirmation is required before this submission can be marked complete."
          : null),
    });
  }

  const nextAttemptAt = result.retryable
    ? new Date(
        Date.now() +
          nextRetryDelayMs({
            attemptNo: attempt.attemptNo,
            baseMs: env.SUBMISSION_RETRY_BASE_MS,
            maxMs: env.SUBMISSION_RETRY_MAX_MS,
          }),
      )
    : null;
  return completeSubmissionAttempt({
    userId,
    submissionId,
    attemptNo: attempt.attemptNo,
    status: "failed",
    externalSubmissionId: result.externalSubmissionId ?? null,
    responseMetadata: result.responseMetadata,
    errorCode: result.errorCode ?? "UNKNOWN_RESPONSE",
    errorMessage: result.errorMessage ?? "Submission failed.",
    nextAttemptAt,
  });
}

export async function retrySubmission(
  userId: string,
  submissionId: string,
  input: unknown,
): Promise<SubmissionView> {
  createSubmissionSchema.pick({ confirm: true }).parse(input);
  const submission = await getSubmission(userId, submissionId);
  const env = getServerEnv();
  if (
    !canRetrySubmission({
      status: submission.status,
      attemptCount: submission.attemptCount,
      maxAttempts: env.SUBMISSION_MAX_ATTEMPTS,
      errorCode: submission.failureCode,
    })
  ) {
    throw new AppError("CONFLICT", "This submission cannot be retried.");
  }
  await queueSubmissionRetry(userId, submissionId);
  const executed = await executeSubmission(userId, submissionId);
  return toSubmissionView(userId, executed);
}

export async function cancelSubmission(
  userId: string,
  submissionId: string,
  input: unknown,
): Promise<SubmissionView> {
  createSubmissionSchema.pick({ confirm: true }).parse(input);
  const cancelled = await cancelSubmissionRecord(userId, submissionId);
  return toSubmissionView(userId, cancelled);
}

export async function completeAssistedSubmission(
  userId: string,
  submissionId: string,
  input: unknown,
): Promise<SubmissionView> {
  const parsed: CompleteAssistedSubmissionInput =
    completeAssistedSubmissionSchema.parse(input);
  const completed = await completeAssistedSubmissionRecord({
    userId,
    submissionId,
    externalReference: parsed.externalReference,
    note: parsed.note,
  });
  return toSubmissionView(userId, completed);
}

export async function getSubmissionSettingsForUser(
  userId: string,
): Promise<SubmissionSettingsRecord> {
  return getSubmissionSettings(userId);
}

export async function updateSubmissionSettingsForUser(
  userId: string,
  input: unknown,
): Promise<SubmissionSettingsRecord> {
  const parsed = submissionSettingsSchema.parse(input);
  return updateSubmissionSettings(userId, parsed);
}

export async function getSubmissionForUser(
  userId: string,
  submissionId: string,
): Promise<SubmissionView> {
  return toSubmissionView(userId, await getSubmission(userId, submissionId));
}

export async function listSubmissionsForApplication(
  userId: string,
  applicationId: string,
): Promise<SubmissionView[]> {
  await getApplication(userId, applicationId);
  const submissions = await listSubmissions(userId, applicationId);
  return Promise.all(submissions.map((item) => toSubmissionView(userId, item)));
}

export function supportedApplicationStatuses(): ApplicationStatus[] {
  return ["draft", "ready_for_review", "approved", "submission_pending"];
}
