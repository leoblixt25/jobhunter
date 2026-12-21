import { beforeEach, describe, expect, it } from "vitest";
import { assistedProvider } from "@/lib/submissions/providers/assisted";
import {
  clearMockSubmissionOutcomes,
  mockProvider,
  setMockSubmissionOutcome,
} from "@/lib/submissions/providers/mock";
import type { SubmissionRequest } from "@/lib/submissions/types";

function request(overrides: Partial<SubmissionRequest> = {}): SubmissionRequest {
  return {
    submissionId: "sub-1",
    userId: "user-1",
    applicationId: "app-1",
    jobId: "job-1",
    idempotencyKey: "submission:app-1:hash:mock",
    approvedPackageHash: "hash",
    mode: "assisted",
    destinationUrl: "https://example.com/apply",
    artifacts: [
      {
        artifactType: "cv",
        sourceId: "doc-1",
        version: 1,
        contentHash: "c1",
        title: "CV",
        bodyText: "CV body",
        metadata: {},
      },
    ],
    legalAttestations: [],
    payloadSnapshot: {
      jobId: "job-1",
      jobTitle: "Engineer",
      employer: "Acme",
      destinationUrl: "https://example.com/apply",
      artifacts: [],
      legalAttestations: [],
      missingInformation: [],
      blockers: [],
      warnings: [],
      packageHash: "hash",
    },
    timeoutMs: 1000,
    ...overrides,
  };
}

describe("submission providers", () => {
  beforeEach(() => {
    clearMockSubmissionOutcomes();
  });

  it("assisted provider never claims external submission", async () => {
    const result = await assistedProvider.submit(request());
    expect(result.status).toBe("needs_user_action");
    expect(result.retryable).toBe(false);
    expect(result.requiresUserAction).toBe(true);
  });

  it("assisted provider validates destination and artifacts", async () => {
    const invalid = await assistedProvider.validate(
      request({ destinationUrl: "http://insecure.example.com", artifacts: [] }),
    );
    expect(invalid.ok).toBe(false);
    expect(invalid.errors.join(" ")).toMatch(/HTTPS/);
    expect(invalid.errors.join(" ")).toMatch(/artifact/i);
  });

  it("mock provider returns deterministic outcomes by idempotency key", async () => {
    setMockSubmissionOutcome("k1", "success");
    setMockSubmissionOutcome("k2", "duplicate");
    setMockSubmissionOutcome("k3", "transient_failure");
    setMockSubmissionOutcome("k4", "unknown_response");

    await expect(
      mockProvider.submit(request({ idempotencyKey: "k1" })),
    ).resolves.toMatchObject({
      status: "submitted",
      externalSubmissionId: expect.any(String),
    });
    await expect(
      mockProvider.submit(request({ idempotencyKey: "k2" })),
    ).resolves.toMatchObject({
      status: "submitted",
      responseMetadata: { duplicate: true, provider: "mock" },
    });
    await expect(
      mockProvider.submit(request({ idempotencyKey: "k3" })),
    ).resolves.toMatchObject({
      status: "failed",
      retryable: true,
      errorCode: "TRANSIENT_UPSTREAM",
    });
    await expect(
      mockProvider.submit(request({ idempotencyKey: "k4" })),
    ).resolves.toMatchObject({
      status: "failed",
      retryable: false,
      errorCode: "UNKNOWN_RESPONSE",
      requiresUserAction: true,
    });
  });
});
