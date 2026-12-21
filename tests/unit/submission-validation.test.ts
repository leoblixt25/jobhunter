import { describe, expect, it } from "vitest";
import {
  createSubmissionSchema,
  submissionSettingsSchema,
} from "@/lib/validation/submission";

describe("submission validation", () => {
  it("requires explicit confirmation for submission", () => {
    expect(() =>
      createSubmissionSchema.parse({
        mode: "assisted",
        confirm: false,
      }),
    ).toThrow();
  });

  it("accepts legal attestation confirmations", () => {
    const parsed = createSubmissionSchema.parse({
      mode: "assisted",
      confirm: true,
      legalAttestationConfirmations: [
        { answerId: "11111111-1111-4111-8111-111111111111", confirm: true },
      ],
    });
    expect(parsed.legalAttestationConfirmations).toHaveLength(1);
  });

  it("rejects disabling individual confirmation when auto-submit is enabled", () => {
    expect(() =>
      submissionSettingsSchema.parse({
        approvalMode: "confirmed_auto",
        autoSubmitEnabled: true,
        autoSubmitRequiresIndividualConfirmation: false,
        autoSubmitMaxPerDay: 5,
      }),
    ).toThrow(/Individual confirmation/);
  });

  it("allows manual default settings", () => {
    const parsed = submissionSettingsSchema.parse({
      approvalMode: "manual",
      autoSubmitEnabled: false,
      autoSubmitRequiresIndividualConfirmation: true,
      autoSubmitMaxPerDay: 0,
    });
    expect(parsed.approvalMode).toBe("manual");
  });
});
