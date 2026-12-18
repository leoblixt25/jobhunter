import "server-only";

import { getServerEnv } from "@/env";
import { AppError } from "@/lib/errors";
import { GeminiProvider } from "./gemini-provider";
import type { AIProvider } from "./provider";

let provider: AIProvider | null = null;

/** Resolves the configured AI provider. Only approved providers are allowed. */
export function getAIProvider(): AIProvider {
  if (provider) return provider;
  const { AI_PROVIDER } = getServerEnv();

  switch (AI_PROVIDER) {
    case "gemini":
      provider = new GeminiProvider();
      return provider;
    default:
      throw new AppError(
        "PRECONDITION_FAILED",
        `Unsupported AI provider: ${AI_PROVIDER}`,
      );
  }
}

export type {
  AIProvider,
  StructuredGenerationInput,
  StructuredGenerationResult,
} from "./provider";
