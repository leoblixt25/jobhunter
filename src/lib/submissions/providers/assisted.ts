import type {
  ApplicationSubmissionProvider,
  SubmissionRequest,
} from "@/lib/submissions/types";

export const ASSISTED_PROVIDER_KEY = "assisted";

function httpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Assisted provider has no external side effects. It validates a package and
 * asks the user to complete submission on the employer's authorized destination.
 */
export const assistedProvider: ApplicationSubmissionProvider = {
  key: ASSISTED_PROVIDER_KEY,
  mode: "assisted",
  available: true,

  async validate(request: SubmissionRequest) {
    const errors: string[] = [];
    if (!httpsUrl(request.destinationUrl)) {
      errors.push("A valid HTTPS application destination is required.");
    }
    if (!request.approvedPackageHash) {
      errors.push("An approved package hash is required.");
    }
    if (request.artifacts.length === 0) {
      errors.push("At least one approved artifact is required.");
    }
    return {
      ok: errors.length === 0,
      errors,
      warnings: [
        "No external submission will be made. Complete the application on the destination site.",
      ],
      missingFacts: [...request.payloadSnapshot.missingInformation],
      requiresIndividualConfirmation: true,
      blocksAutoSubmission: true,
    };
  },

  async submit() {
    return {
      status: "needs_user_action",
      responseMetadata: {
        instructions:
          "Open the destination URL, submit the prepared package yourself, then mark completion in JobHunter.",
      },
      retryable: false,
      requiresUserAction: true,
    };
  },

  async getStatus() {
    return {
      status: "pending",
      requiresUserAction: true,
    };
  },

  async cancel() {
    return { ok: true };
  },
};
