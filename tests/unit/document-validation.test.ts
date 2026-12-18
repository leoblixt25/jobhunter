import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  matchesDeclaredType,
  sanitizeFileName,
  validateUpload,
} from "@/lib/documents/file-types";

const sampleCv = readFileSync(resolve(process.cwd(), "tests/fixtures/sample-cv.txt"));

function asBytes(buffer: Buffer): Uint8Array {
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

describe("CV upload validation", () => {
  it("accepts the sample TXT CV", () => {
    const bytes = asBytes(sampleCv);
    const result = validateUpload({
      fileName: "sample-cv.txt",
      mimeType: "text/plain",
      sizeBytes: bytes.length,
      bytes,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.extension).toBe("txt");
      expect(result.value.fileName).toBe("sample-cv.txt");
    }
  });

  it("accepts PDF and DOCX magic bytes", () => {
    expect(matchesDeclaredType(asBytes(Buffer.from("%PDF-1.7\n")), "pdf")).toBe(true);
    expect(
      matchesDeclaredType(asBytes(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00])), "docx"),
    ).toBe(true);
    expect(matchesDeclaredType(asBytes(Buffer.from("plain text")), "pdf")).toBe(false);
  });

  it("rejects a renamed file whose content does not match its declared type", () => {
    const bytes = asBytes(Buffer.from("this is definitely not a pdf"));
    const result = validateUpload({
      fileName: "cv.pdf",
      mimeType: "application/pdf",
      sizeBytes: bytes.length,
      bytes,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/content does not match/i);
  });

  it("rejects unsupported types and mismatched file names", () => {
    const bytes = asBytes(sampleCv);
    expect(
      validateUpload({
        fileName: "cv.exe",
        mimeType: "application/octet-stream",
        sizeBytes: bytes.length,
        bytes,
      }).ok,
    ).toBe(false);
    expect(
      validateUpload({
        fileName: "cv.pdf",
        mimeType: "text/plain",
        sizeBytes: bytes.length,
        bytes,
      }).ok,
    ).toBe(false);
  });

  it("sanitizes stored file names", () => {
    expect(sanitizeFileName("..\\..\\My CV (final).txt")).toBe("My-CV-final.txt");
  });
});
