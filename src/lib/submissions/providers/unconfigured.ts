import "server-only";

import { AppError } from "@/lib/errors";
import type { ApplicationSubmissionProvider } from "@/lib/submissions/types";

/** Placeholder only. A real connector is added only after documented API authorization. */
export const unconfiguredAuthorizedProvider: ApplicationSubmissionProvider = {
  key: "authorized-api",
  mode: "authorized_api",
  available: false,

  async validate() {
    return {
      ok: false,
      errors: ["No authorized direct-submission connector is configured."],
      warnings: [],
      missingFacts: [],
      requiresIndividualConfirmation: true,
      blocksAutoSubmission: true,
    };
  },

  async submit() {
    throw new AppError(
      "PRECONDITION_FAILED",
      "No authorized direct-submission connector is configured. Use assisted submission.",
    );
  },
};
