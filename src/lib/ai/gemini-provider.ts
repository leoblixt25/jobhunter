import "server-only";

import { zodToJsonSchema } from "zod-to-json-schema";
import { getServerEnv } from "@/env";
import { AppError } from "@/lib/errors";
import type {
  AIProvider,
  StructuredGenerationInput,
  StructuredGenerationResult,
} from "./provider";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";

function jsonSchemaFor(
  schema: StructuredGenerationInput["schema"],
): Record<string, unknown> {
  const converted = zodToJsonSchema(schema, { $refStrategy: "none" }) as Record<
    string,
    unknown
  >;
  delete converted.$schema;
  delete converted.definitions;
  return converted;
}

/** Gemini REST implementation of the provider-neutral AI facade (Workers-compatible). */
export class GeminiProvider implements AIProvider {
  readonly providerId = "gemini";

  async generateStructured<T>(
    input: StructuredGenerationInput,
  ): Promise<StructuredGenerationResult<T>> {
    const env = getServerEnv();
    const modelId = input.model ?? env.AI_MODEL_EXTRACTION;
    if (!env.GEMINI_API_KEY) {
      throw new AppError(
        "PRECONDITION_FAILED",
        "AI extraction is not configured. Set GEMINI_API_KEY on the server.",
      );
    }

    const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(modelId)}:generateContent`;
    const body = {
      systemInstruction: { parts: [{ text: input.system }] },
      contents: [{ role: "user", parts: [{ text: input.prompt }] }],
      generationConfig: {
        temperature: input.temperature ?? 0,
        responseMimeType: "application/json",
        responseSchema: jsonSchemaFor(input.schema),
      },
    };

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": env.GEMINI_API_KEY,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(env.AI_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`Gemini API responded with ${response.status}`);
      }
      const payload = (await response.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
          finishReason?: string;
        }>;
      };
      const candidate = payload.candidates?.[0];
      const text = candidate?.content?.parts
        ?.map((part) => part.text ?? "")
        .join("")
        .trim();
      if (!text) {
        throw new Error("Gemini API returned no content");
      }
      const parsed = input.schema.safeParse(JSON.parse(text));
      if (!parsed.success) {
        throw new Error("Gemini response did not match the expected schema");
      }
      return {
        data: parsed.data as T,
        model: modelId,
        finishReason: candidate?.finishReason,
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
