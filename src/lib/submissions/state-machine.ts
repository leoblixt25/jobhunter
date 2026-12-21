import { AppError } from "@/lib/errors";
import type {
  ApplicationStatus,
  DisplayState,
  SubmissionStatus,
} from "@/lib/submissions/types";

export const applicationTransitions: Record<
  ApplicationStatus,
  readonly ApplicationStatus[]
> = {
  draft: ["ready_for_review", "withdrawn", "closed"],
  ready_for_review: ["draft", "approved", "withdrawn", "closed"],
  approved: ["submission_pending", "ready_for_review", "withdrawn", "closed"],
  submission_pending: ["submitted", "submission_failed", "needs_user_action", "closed"],
  submission_failed: ["submission_pending", "ready_for_review", "closed"],
  needs_user_action: ["ready_for_review", "approved", "closed"],
  submitted: ["interview", "offer", "rejected", "withdrawn", "closed"],
  interview: ["offer", "rejected", "withdrawn", "closed"],
  offer: ["rejected", "withdrawn", "closed"],
  rejected: ["closed"],
  withdrawn: ["closed"],
  closed: [],
};

export function assertApplicationTransition(
  from: ApplicationStatus,
  to: ApplicationStatus,
): void {
  if (!applicationTransitions[from].includes(to)) {
    throw new AppError(
      "CONFLICT",
      `Application state ${from} cannot transition to ${to}.`,
    );
  }
}

export function canTransitionApplication(
  from: ApplicationStatus,
  to: ApplicationStatus,
): boolean {
  return applicationTransitions[from].includes(to);
}

export function displayState(
  applicationStatus: ApplicationStatus,
  submissionStatus?: SubmissionStatus | null,
): DisplayState {
  switch (applicationStatus) {
    case "draft":
      return "Prepared";
    case "ready_for_review":
      return "Awaiting approval";
    case "approved":
      return "Approved";
    case "submission_pending":
      return submissionStatus === "cancelled" ? "Closed" : "Submitting";
    case "submission_failed":
      return "Failed";
    case "needs_user_action":
      return "Needs user action";
    case "submitted":
    case "interview":
    case "offer":
      return "Submitted";
    case "rejected":
    case "withdrawn":
    case "closed":
      return "Closed";
  }
}

const NON_RETRYABLE_CODES = new Set([
  "VALIDATION_ERROR",
  "NOT_CONFIGURED",
  "AUTH_ERROR",
  "LEGAL_CONFIRMATION_REQUIRED",
  "UNKNOWN_RESPONSE",
  "USER_CANCELLED",
]);

export function isRetryableFailure(errorCode: string | null | undefined): boolean {
  return Boolean(errorCode) && !NON_RETRYABLE_CODES.has(errorCode as string);
}

export function canRetrySubmission(input: {
  status: SubmissionStatus;
  attemptCount: number;
  maxAttempts: number;
  errorCode: string | null;
}): boolean {
  return (
    input.status === "failed" &&
    input.attemptCount > 0 &&
    input.attemptCount < input.maxAttempts &&
    isRetryableFailure(input.errorCode)
  );
}

export function nextRetryDelayMs(input: {
  attemptNo: number;
  baseMs: number;
  maxMs: number;
}): number {
  const exponent = Math.max(0, input.attemptNo - 1);
  return Math.min(input.maxMs, input.baseMs * 2 ** exponent);
}

export function applicationStatusForSubmissionStatus(
  status: SubmissionStatus,
): ApplicationStatus {
  switch (status) {
    case "queued":
    case "in_progress":
      return "submission_pending";
    case "submitted":
      return "submitted";
    case "failed":
      return "submission_failed";
    case "needs_user_action":
      return "needs_user_action";
    case "cancelled":
      return "closed";
  }
}
