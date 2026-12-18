import "server-only";

import mammoth from "mammoth";
import { getServerEnv } from "@/env";
import type { AllowedDocumentMimeType } from "./file-types";

export type ExtractedText = {
  text: string;
  truncated: boolean;
  characterCount: number;
};

function normalize(text: string, maxChars: number): ExtractedText {
  const normalized = text
    .replace(/\r\n?/g, "\n")
    .replace(/[\t ]+/g, " ")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
  return {
    text: normalized.slice(0, maxChars),
    truncated: normalized.length > maxChars,
    characterCount: Math.min(normalized.length, maxChars),
  };
}

async function extractPdf(bytes: Uint8Array): Promise<string> {
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: bytes });
  try {
    const result = await parser.getText();
    return result.text;
  } finally {
    await parser.destroy();
  }
}

/**
 * Converts an uploaded CV into plain text. No data is added or inferred here.
 */
export async function extractDocumentText(input: {
  bytes: Uint8Array;
  mimeType: AllowedDocumentMimeType;
  fileName: string;
}): Promise<ExtractedText> {
  const maxChars = getServerEnv().AI_MAX_INPUT_CHARS;

  if (input.mimeType === "text/plain") {
    return normalize(new TextDecoder("utf-8").decode(input.bytes), maxChars);
  }

  if (
    input.mimeType ===
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    const result = await mammoth.extractRawText({ buffer: Buffer.from(input.bytes) });
    return normalize(result.value, maxChars);
  }

  if (input.mimeType === "application/pdf") {
    return normalize(await extractPdf(input.bytes), maxChars);
  }

  throw new Error(`Unsupported document type: ${input.mimeType}`);
}
