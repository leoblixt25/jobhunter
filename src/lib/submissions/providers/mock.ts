import { createHash } from "node:crypto";
import type {
  ApplicationSubmissionProvider,
  SubmissionRequest,
  SubmissionResult,
} from "@/lib/submissions/types";

export const MOCK_PROVIDER_KEY = "mock";
export type MockSubmissionOutcome =
  "success" | "duplicate" | "transient_failure" | "unknown_response";

const outcomes = new Map<string, MockSubmissionOutcome>();

export function setMockSubmissionOutcome(
  idempotencyKey: string,
  outcome: MockSubmissionOutcome,
): void {
  outcomes.set(idempotencyKey, outcome);
}

export function clearMockSubmissionOutcomes(): void {
  outcomes.clear();
}

function externalIdFor(request: SubmissionRequest): string {
  return `mock-${createHash("sha256")
    .update(request.idempotencyKey)
    .digest("hex")
    .slice(0, 24)}`;
}

function resultFor(request: SubmissionRequest): SubmissionResult {
  const outcome = outcomes.get(request.idempotencyKey) ?? "success";
  const externalSubmissionId = externalIdFor(request);
  switch (outcome) {
    case "duplicate":
      return {
        status: "submitted",
        externalSubmissionId,
        responseMetadata: { duplicate: true, provider: MOCK_PROVIDER_KEY },
        retryable: false,
      };
    case "transient_failure":
      return {
        status: "failed",
        responseMetadata: { provider: MOCK_PROVIDER_KEY },
        retryable: true,
        errorCode: "TRANSIENT_UPSTREAM",
        errorMessage: "Mock provider returned a transient error.",
      };
    case "unknown_response":
      return {
        status: "failed",
        responseMetadata: { provider: MOCK_PROVIDER_KEY },
        retryable: false,
        errorCode: "UNKNOWN_RESPONSE",
        errorMessage: "Mock provider returned an unrecognised response.",
        requiresUserAction: true,
      };
    case "success":
    default:
      return {
        status: "submitted",
        externalSubmissionId,
        responseMetadata: { provider: MOCK_PROVIDER_KEY },
        retryable: false,
      };
  }
}

/** Local-only provider for deterministic tests; never registered in production. */
export const mockProvider: ApplicationSubmissionProvider = {
  key: MOCK_PROVIDER_KEY,
  mode: "authorized_api",
  available: true,

  async validate(request: SubmissionRequest) {
    return {
      ok: request.artifacts.length > 0 && Boolean(request.approvedPackageHash),
      errors:
        request.artifacts.length === 0 ? ["No approved artifacts were supplied."] : [],
      warnings: ["Mock provider is only available outside production."],
      missingFacts: [...request.payloadSnapshot.missingInformation],
      requiresIndividualConfirmation: false,
      blocksAutoSubmission: false,
    };
  },

  async submit(request: SubmissionRequest) {
    return resultFor(request);
  },

  async getStatus(request: SubmissionRequest) {
    const outcome = outcomes.get(request.idempotencyKey) ?? "success";
    if (outcome === "success" || outcome === "duplicate") {
      return {
        status: "submitted",
        externalSubmissionId: externalIdFor(request),
        requiresUserAction: false,
      };
    }
    return { status: "pending", requiresUserAction: true };
  },

  async cancel() {
    return { ok: true };
  },
};
