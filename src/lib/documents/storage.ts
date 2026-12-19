import "server-only";

import { getFirebaseAdmin } from "@/lib/firebase/server";
import { AppError } from "@/lib/errors";

export const DOCUMENT_PATH_PREFIX = "users";

export function buildStoragePath(
  userId: string,
  documentId: string,
  fileName: string,
): string {
  return `${DOCUMENT_PATH_PREFIX}/${userId}/documents/${documentId}/${fileName}`;
}

/** Prevents a stored path from pointing outside the signed-in user's folder. */
export function assertUserStoragePath(userId: string, storagePath: string): void {
  const expectedPrefix = `${DOCUMENT_PATH_PREFIX}/${userId}/`;
  if (!storagePath.startsWith(expectedPrefix) || storagePath.includes("..")) {
    throw new AppError("FORBIDDEN", "You do not have access to this file.");
  }
}

function bucket() {
  return getFirebaseAdmin().storage.bucket();
}

export async function uploadOriginalDocument(input: {
  userId: string;
  documentId: string;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  sha256: string;
}): Promise<string> {
  const path = buildStoragePath(input.userId, input.documentId, input.fileName);
  const file = bucket().file(path);
  await file.save(Buffer.from(input.bytes), {
    contentType: input.mimeType,
    resumable: false,
    metadata: {
      metadata: {
        uid: input.userId,
        documentId: input.documentId,
        sha256: input.sha256,
      },
    },
  });
  return path;
}

export async function downloadOriginalDocument(
  userId: string,
  storagePath: string,
): Promise<Buffer> {
  assertUserStoragePath(userId, storagePath);
  const [bytes] = await bucket().file(storagePath).download();
  return bytes;
}

export async function getDocumentDownloadUrl(
  userId: string,
  storagePath: string,
): Promise<string> {
  assertUserStoragePath(userId, storagePath);
  const [url] = await bucket()
    .file(storagePath)
    .getSignedUrl({ action: "read", expires: Date.now() + 5 * 60 * 1000 });
  return url;
}

export async function deleteOriginalDocument(
  userId: string,
  storagePath: string,
): Promise<void> {
  assertUserStoragePath(userId, storagePath);
  await bucket().file(storagePath).delete({ ignoreNotFound: true });
}

export function buildGeneratedExportPath(
  userId: string,
  generationId: string,
  fileName: string,
): string {
  return `${DOCUMENT_PATH_PREFIX}/${userId}/generated/${generationId}/exports/${fileName}`;
}

export function assertGeneratedExportPath(userId: string, storagePath: string): void {
  const expectedPrefix = `${DOCUMENT_PATH_PREFIX}/${userId}/generated/`;
  if (!storagePath.startsWith(expectedPrefix) || storagePath.includes("..")) {
    throw new AppError("FORBIDDEN", "You do not have access to this generated file.");
  }
}

export async function uploadGeneratedExport(input: {
  userId: string;
  generationId: string;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  sha256: string;
}): Promise<string> {
  const path = buildGeneratedExportPath(input.userId, input.generationId, input.fileName);
  const file = bucket().file(path);
  await file.save(Buffer.from(input.bytes), {
    contentType: input.mimeType,
    resumable: false,
    metadata: {
      metadata: {
        uid: input.userId,
        generationId: input.generationId,
        sha256: input.sha256,
      },
    },
  });
  return path;
}

export async function getGeneratedExportUrl(
  userId: string,
  storagePath: string,
): Promise<string> {
  assertGeneratedExportPath(userId, storagePath);
  const [url] = await bucket()
    .file(storagePath)
    .getSignedUrl({ action: "read", expires: Date.now() + 5 * 60 * 1000 });
  return url;
}
