import { describe, expect, it } from "vitest";
import {
  applicationStatusForSubmissionStatus,
  assertApplicationTransition,
  canRetrySubmission,
  displayState,
  isRetryableFailure,
  nextRetryDelayMs,
} from "@/lib/submissions/state-machine";

describe("submission state machine", () => {
  it("allows the happy path transitions", () => {
    expect(() => assertApplicationTransition("draft", "ready_for_review")).not.toThrow();
    expect(() =>
      assertApplicationTransition("ready_for_review", "approved"),
    ).not.toThrow();
    expect(() =>
      assertApplicationTransition("approved", "submission_pending"),
    ).not.toThrow();
    expect(() =>
      assertApplicationTransition("submission_pending", "submitted"),
    ).not.toThrow();
  });

  it("rejects invalid transitions", () => {
    expect(() => assertApplicationTransition("draft", "submitted")).toThrow(
      /cannot transition/i,
    );
    expect(() => assertApplicationTransition("submitted", "approved")).toThrow(
      /cannot transition/i,
    );
  });

  it("maps submission status to application status", () => {
    expect(applicationStatusForSubmissionStatus("queued")).toBe("submission_pending");
    expect(applicationStatusForSubmissionStatus("in_progress")).toBe(
      "submission_pending",
    );
    expect(applicationStatusForSubmissionStatus("submitted")).toBe("submitted");
    expect(applicationStatusForSubmissionStatus("failed")).toBe("submission_failed");
    expect(applicationStatusForSubmissionStatus("needs_user_action")).toBe(
      "needs_user_action",
    );
    expect(applicationStatusForSubmissionStatus("cancelled")).toBe("closed");
  });

  it("computes display state", () => {
    expect(displayState("ready_for_review")).toBe("Awaiting approval");
    expect(displayState("approved")).toBe("Approved");
    expect(displayState("submission_pending", "queued")).toBe("Submitting");
    expect(displayState("submission_failed")).toBe("Failed");
    expect(displayState("needs_user_action")).toBe("Needs user action");
  });

  it("classifies retryable failures and respects max attempts", () => {
    expect(isRetryableFailure("TRANSIENT_UPSTREAM")).toBe(true);
    expect(isRetryableFailure("UNKNOWN_RESPONSE")).toBe(false);
    expect(isRetryableFailure("VALIDATION_ERROR")).toBe(false);

    expect(
      canRetrySubmission({
        status: "failed",
        attemptCount: 1,
        maxAttempts: 3,
        errorCode: "TRANSIENT_UPSTREAM",
      }),
    ).toBe(true);
    expect(
      canRetrySubmission({
        status: "failed",
        attemptCount: 3,
        maxAttempts: 3,
        errorCode: "TRANSIENT_UPSTREAM",
      }),
    ).toBe(false);
    expect(
      canRetrySubmission({
        status: "failed",
        attemptCount: 1,
        maxAttempts: 3,
        errorCode: "UNKNOWN_RESPONSE",
      }),
    ).toBe(false);
  });

  it("uses exponential backoff with cap", () => {
    expect(nextRetryDelayMs({ attemptNo: 1, baseMs: 1000, maxMs: 60000 })).toBe(1000);
    expect(nextRetryDelayMs({ attemptNo: 2, baseMs: 1000, maxMs: 60000 })).toBe(2000);
    expect(nextRetryDelayMs({ attemptNo: 5, baseMs: 1000, maxMs: 5000 })).toBe(5000);
  });
});
