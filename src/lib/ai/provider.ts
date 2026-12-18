import type { z } from "zod";

/**
 * Provider-neutral AI interface. Domain flows depend on this abstraction,
 * not on a provider SDK, so providers can be swapped via configuration.
 */
export type StructuredGenerationInput = {
  flowName: string;
  system: string;
  prompt: string;
  /** Any Zod schema; the provider casts its inferred output to T. */
  schema: z.ZodTypeAny;
  model?: string;
  temperature?: number;
};

export type StructuredGenerationResult<T> = {
  data: T | null;
  model: string;
  finishReason?: string;
};

export interface AIProvider {
  readonly providerId: string;
  generateStructured<T>(
    input: StructuredGenerationInput,
  ): Promise<StructuredGenerationResult<T>>;
}
