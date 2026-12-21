import type { ArtifactType, SubmissionMode } from "@/lib/validation/submission";

export type ApplicationStatus =
  | "draft"
  | "ready_for_review"
  | "approved"
  | "submission_pending"
  | "submitted"
  | "submission_failed"
  | "needs_user_action"
  | "interview"
  | "offer"
  | "rejected"
  | "withdrawn"
  | "closed";

export type DisplayState =
  | "Prepared"
  | "Awaiting approval"
  | "Approved"
  | "Submitting"
  | "Submitted"
  | "Failed"
  | "Needs user action"
  | "Closed";

export type SubmissionStatus =
  "queued" | "in_progress" | "submitted" | "failed" | "needs_user_action" | "cancelled";

export type PackageArtifact = {
  artifactType: ArtifactType;
  sourceId: string;
  version: number;
  contentHash: string;
  title: string;
  bodyText: string;
  metadata: Record<string, unknown>;
};

export type LegalAttestation = {
  answerId: string;
  questionText: string;
  answerText: string;
};

export type PackageSnapshot = {
  jobId: string;
  jobTitle: string;
  employer: string;
  destinationUrl: string;
  artifacts: PackageArtifact[];
  legalAttestations: LegalAttestation[];
  missingInformation: string[];
  blockers: string[];
  warnings: string[];
  packageHash: string;
};

export type SubmissionRequest = {
  submissionId: string;
  userId: string;
  applicationId: string;
  jobId: string;
  idempotencyKey: string;
  approvedPackageHash: string;
  mode: SubmissionMode;
  destinationUrl: string;
  artifacts: PackageArtifact[];
  legalAttestations: LegalAttestation[];
  payloadSnapshot: PackageSnapshot;
  timeoutMs: number;
};

export type SubmissionValidationResult = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  missingFacts: string[];
  requiresIndividualConfirmation: boolean;
  blocksAutoSubmission: boolean;
};

export type SubmissionResult = {
  status: "submitted" | "failed" | "needs_user_action";
  externalSubmissionId?: string;
  responseMetadata: Record<string, unknown>;
  retryable: boolean;
  errorCode?: string;
  errorMessage?: string;
  requiresUserAction?: boolean;
};

export type SubmissionStatusResult = {
  status: "submitted" | "pending" | "unknown";
  externalSubmissionId?: string;
  requiresUserAction: boolean;
};

export type SubmissionCancelResult = {
  ok: boolean;
  message?: string;
};

/** Provider-neutral application submission boundary. Implementations never bypass provider controls. */
export interface ApplicationSubmissionProvider {
  readonly key: string;
  readonly mode: SubmissionMode;
  readonly available: boolean;
  validate(request: SubmissionRequest): Promise<SubmissionValidationResult>;
  submit(request: SubmissionRequest): Promise<SubmissionResult>;
  getStatus?(request: SubmissionRequest): Promise<SubmissionStatusResult>;
  cancel?(request: SubmissionRequest): Promise<SubmissionCancelResult>;
}

export type SubmissionAdapter = ApplicationSubmissionProvider;
