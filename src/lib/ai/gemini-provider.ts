import "server-only";

import { googleAI } from "@genkit-ai/google-genai";
import { genkit, type Genkit } from "genkit";
import { getServerEnv } from "@/env";
import { AppError } from "@/lib/errors";
import type {
  AIProvider,
  StructuredGenerationInput,
  StructuredGenerationResult,
} from "./provider";

let ai: Genkit | null = null;

function getGenkit(): Genkit {
  const env = getServerEnv();
  if (!env.GEMINI_API_KEY) {
    throw new AppError(
      "PRECONDITION_FAILED",
      "AI extraction is not configured. Set GEMINI_API_KEY on the server.",
    );
  }
  if (!ai) {
    ai = genkit({
      plugins: [googleAI({ apiKey: env.GEMINI_API_KEY })],
      model: googleAI.model(env.AI_MODEL_EXTRACTION),
    });
  }
  return ai;
}

/** Genkit + Gemini implementation of the provider-neutral AI facade. */
export class GeminiProvider implements AIProvider {
  readonly providerId = "gemini";

  async generateStructured<T>(
    input: StructuredGenerationInput,
  ): Promise<StructuredGenerationResult<T>> {
    const env = getServerEnv();
    const modelId = input.model ?? env.AI_MODEL_EXTRACTION;
    const genkitClient = getGenkit();

    try {
      const response = await genkitClient.generate({
        model: googleAI.model(modelId),
        system: input.system,
        prompt: input.prompt,
        output: { schema: input.schema },
        config: { temperature: input.temperature ?? 0 },
        abortSignal: AbortSignal.timeout(env.AI_TIMEOUT_MS),
      });

      return {
        data: (response.output as T | undefined) ?? null,
        model: modelId,
        finishReason: response.finishReason,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("Gemini structured generation failed", {
        flowName: input.flowName,
        model: modelId,
      });
      throw new AppError(
        "INTERNAL_ERROR",
        "AI extraction failed. Please try again; no unverified facts were added.",
      );
    }
  }
}
