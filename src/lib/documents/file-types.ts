/**
 * File-type validation for CV uploads. This module is pure so it can be
 * unit-tested without Firebase or Next.js runtime dependencies.
 */

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const MAX_FILENAME_LENGTH = 120;

export const ALLOWED_DOCUMENT_MIME_TYPES = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
} as const;

export type AllowedDocumentMimeType =
  (typeof ALLOWED_DOCUMENT_MIME_TYPES)[keyof typeof ALLOWED_DOCUMENT_MIME_TYPES];

export type DocumentExtension = keyof typeof ALLOWED_DOCUMENT_MIME_TYPES;

export type ValidatedUpload = {
  fileName: string;
  mimeType: AllowedDocumentMimeType;
  extension: DocumentExtension;
};

export function extensionForMime(mimeType: string): DocumentExtension | null {
  const entry = Object.entries(ALLOWED_DOCUMENT_MIME_TYPES).find(
    ([, mime]) => mime === mimeType,
  );
  return entry ? (entry[0] as DocumentExtension) : null;
}

export function sanitizeFileName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? "document";
  const cleaned = base
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/-\./g, ".")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_FILENAME_LENGTH);
  return cleaned || "document";
}

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  return signature.every((byte, index) => bytes[index] === byte);
}

function isUtf8(bytes: Uint8Array): boolean {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/** Rejects files whose content does not match the declared type. */
export function matchesDeclaredType(
  bytes: Uint8Array,
  extension: DocumentExtension,
): boolean {
  if (bytes.length === 0) return false;
  switch (extension) {
    case "pdf":
      return startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
    case "docx":
      return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]); // PK\x03\x04
    case "txt":
      return !bytes.includes(0) && isUtf8(bytes);
  }
}

export function validateUpload(input: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  bytes: Uint8Array;
}): { ok: true; value: ValidatedUpload } | { ok: false; message: string } {
  if (!Number.isInteger(input.sizeBytes) || input.sizeBytes <= 0) {
    return { ok: false, message: "The file must not be empty." };
  }
  if (input.sizeBytes > MAX_DOCUMENT_BYTES) {
    return { ok: false, message: "Files must be 10 MB or smaller." };
  }
  if (input.bytes.length !== input.sizeBytes) {
    return { ok: false, message: "The uploaded file size does not match its metadata." };
  }

  const expectedExtension = extensionForMime(input.mimeType);
  if (!expectedExtension) {
    return { ok: false, message: "Only PDF, DOCX, and TXT files are supported." };
  }

  const fileName = sanitizeFileName(input.fileName);
  const actualExtension = fileName.split(".").pop()?.toLowerCase();
  if (actualExtension !== expectedExtension) {
    return { ok: false, message: "The file name does not match the selected file type." };
  }
  if (!matchesDeclaredType(input.bytes, expectedExtension)) {
    return {
      ok: false,
      message: "The file content does not match the selected file type.",
    };
  }

  return {
    ok: true,
    value: {
      fileName,
      mimeType: ALLOWED_DOCUMENT_MIME_TYPES[expectedExtension],
      extension: expectedExtension,
    },
  };
}
