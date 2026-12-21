import "server-only";

import { getServerEnv } from "@/env";
import { AppError } from "@/lib/errors";
import type { ApplicationSubmissionProvider } from "@/lib/submissions/types";
import { assistedProvider } from "@/lib/submissions/providers/assisted";
import { mockProvider } from "@/lib/submissions/providers/mock";
import { unconfiguredAuthorizedProvider } from "@/lib/submissions/providers/unconfigured";

export function getSubmissionProvider(key?: string): ApplicationSubmissionProvider {
  const env = getServerEnv();
  const providerKey = key ?? env.SUBMISSION_PROVIDER;

  if (providerKey === assistedProvider.key) return assistedProvider;
  if (providerKey === mockProvider.key) {
    if (env.NODE_ENV === "production") {
      throw new AppError(
        "PRECONDITION_FAILED",
        "The mock submission provider is disabled in production.",
      );
    }
    return mockProvider;
  }
  if (providerKey === unconfiguredAuthorizedProvider.key) {
    return unconfiguredAuthorizedProvider;
  }
  throw new AppError("VALIDATION_ERROR", `Unknown submission provider: ${providerKey}`);
}

export function listSubmissionProviders() {
  const env = getServerEnv();
  return [
    {
      key: assistedProvider.key,
      mode: assistedProvider.mode,
      available: assistedProvider.available,
    },
    ...(env.NODE_ENV === "production"
      ? []
      : [
          {
            key: mockProvider.key,
            mode: mockProvider.mode,
            available: mockProvider.available,
          },
        ]),
    {
      key: unconfiguredAuthorizedProvider.key,
      mode: unconfiguredAuthorizedProvider.mode,
      available: false,
    },
  ];
}
