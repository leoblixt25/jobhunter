import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { getServerEnv } from "@/env";
import { runCvExtraction } from "@/lib/ai/extract-cv";
import { CV_EXTRACTION_PROMPT_VERSION } from "@/lib/ai/cv-extraction-schema";
import type { CareerFactWithSource } from "@/lib/career/fact-schema";
import { applyFactsToProfile } from "@/lib/career/apply-facts";
import { factsFromExtraction } from "@/lib/career/facts";
import {
  completeAiRun,
  completeExtraction,
  createAiRun,
  createDocumentRecord,
  createExtraction,
  getDocument,
  getLatestExtraction,
  insertFacts,
  listFactsForDocument,
  markExtractionApplied,
  softDeleteDocument,
  updateDocumentStatus,
} from "@/lib/db/repositories/documents";
import {
  getProfile,
  getUserByFirebaseUid,
  saveProfile,
} from "@/lib/db/repositories/profile";
import { AppError } from "@/lib/errors";
import { requireVerifiedSessionUser } from "@/lib/auth/session";
import { calculateProfileCompletion } from "@/lib/profile-completion";
import { profileSchema } from "@/lib/validation/profile";
import { validateUpload } from "./file-types";
import { extractDocumentText } from "./extract-text";
import {
  buildStoragePath,
  deleteOriginalDocument,
  downloadOriginalDocument,
  uploadOriginalDocument,
} from "./storage";

/** Derives the internal user id from the verified session; never from the client. */
export async function currentUserId(): Promise<string> {
  const session = await requireVerifiedSessionUser();
  const user = await getUserByFirebaseUid(session.uid);
  if (!user) throw new AppError("NOT_FOUND", "User record not found.");
  return user.id;
}

export async function uploadCvDocument(userId: string, file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const validation = validateUpload({
    fileName: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
    bytes,
  });
  if (!validation.ok) throw new AppError("VALIDATION_ERROR", validation.message);

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const documentId = randomUUID();
  const storagePath = buildStoragePath(userId, documentId, validation.value.fileName);

  const document = await createDocumentRecord({
    id: documentId,
    userId,
    fileName: validation.value.fileName,
    mimeType: validation.value.mimeType,
    sizeBytes: file.size,
    storagePath,
    sha256,
  });

  try {
    await uploadOriginalDocument({
      userId,
      documentId,
      fileName: validation.value.fileName,
      mimeType: validation.value.mimeType,
      bytes,
      sha256,
    });
  } catch (error) {
    await updateDocumentStatus(userId, documentId, "failed", "Storage upload failed.");
    console.error("CV storage upload failed", { documentId, error });
    throw new AppError("INTERNAL_ERROR", "Could not store the uploaded document.");
  }

  return document;
}

export type ExtractionDetail = {
  extraction: NonNullable<Awaited<ReturnType<typeof getLatestExtraction>>>;
  facts: CareerFactWithSource[];
};

/** Runs grounded extraction and stores proposals. Existing facts are never overwritten. */
export async function extractCvDocument(
  userId: string,
  documentId: string,
): Promise<ExtractionDetail> {
  const document = await getDocument(userId, documentId);
  const bytes = await downloadOriginalDocument(userId, document.storagePath);
  const parsed = await extractDocumentText({
    bytes,
    mimeType: document.mimeType as
      | "application/pdf"
      | "text/plain"
      | "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    fileName: document.fileName,
  });

  const inputHash = createHash("sha256")
    .update(`${CV_EXTRACTION_PROMPT_VERSION}|${document.sha256 ?? ""}|${parsed.text}`)
    .digest("hex");

  const previous = await getLatestExtraction(userId, documentId);
  if (
    previous &&
    previous.inputHash === inputHash &&
    previous.status !== "failed" &&
    previous.status !== "pending"
  ) {
    return {
      extraction: previous,
      facts: await listFactsForDocument(userId, documentId),
    };
  }

  await updateDocumentStatus(userId, documentId, "processing");
  const runId = await createAiRun({
    userId,
    flowName: "extractCvProfile",
    provider: "gemini",
    model: getServerEnv().AI_MODEL_EXTRACTION,
    promptVersion: CV_EXTRACTION_PROMPT_VERSION,
    inputSummary: `${parsed.characterCount} characters from ${document.fileName}`,
  });
  const extraction = await createExtraction({
    userId,
    documentId,
    aiGenerationRunId: runId,
    promptVersion: CV_EXTRACTION_PROMPT_VERSION,
    inputHash,
  });

  try {
    const result = await runCvExtraction({
      text: parsed.text,
      fileName: document.fileName,
    });
    const proposal = factsFromExtraction(result.extraction, parsed.text);
    const warnings = [
      ...result.warnings,
      ...(parsed.truncated ? ["The document was truncated before extraction."] : []),
      ...(proposal.rejectedUngrounded > 0
        ? [
            `${proposal.rejectedUngrounded} extracted values were discarded because they were not grounded in the source text.`,
          ]
        : []),
    ];

    const completed = await completeExtraction(userId, extraction.id, {
      status: "needs_review",
      model: result.model,
      extractedData: result.extraction as unknown as Record<string, unknown>,
      warnings,
      rawText: parsed.text,
    });
    const facts = await insertFacts(userId, documentId, extraction.id, proposal.facts);
    await completeAiRun(userId, runId, "succeeded");
    await updateDocumentStatus(userId, documentId, "ready");

    return { extraction: completed, facts };
  } catch (error) {
    const message = error instanceof AppError ? error.message : "Extraction failed.";
    await completeExtraction(userId, extraction.id, {
      status: "failed",
      model: "unknown",
      extractedData: {},
      warnings: [],
      rawText: parsed.text,
      errorMessage: message,
    });
    await completeAiRun(userId, runId, "failed", message);
    await updateDocumentStatus(userId, documentId, "failed", message);
    throw error;
  }
}

export async function applyApprovedFacts(userId: string, documentId: string) {
  await getDocument(userId, documentId);
  const extraction = await getLatestExtraction(userId, documentId);
  if (!extraction || extraction.status === "failed" || extraction.status === "pending") {
    throw new AppError(
      "PRECONDITION_FAILED",
      "There is no completed extraction to apply.",
    );
  }

  const facts = await listFactsForDocument(userId, documentId);
  const approved = facts.filter(
    (fact) =>
      fact.verificationStatus === "verified" && fact.confirmationStatus === "confirmed",
  );
  if (approved.length === 0) {
    throw new AppError(
      "PRECONDITION_FAILED",
      "Approve at least one fact before applying it to your profile.",
    );
  }

  const current = profileSchema.parse(await getProfile(userId));
  const updated = applyFactsToProfile(current, approved);
  const completion = calculateProfileCompletion(updated);
  const profile = await saveProfile(userId, updated, completion.score);
  await markExtractionApplied(userId, extraction.id);

  return {
    profile,
    appliedFactCount: approved.length,
    completenessScore: completion.score,
  };
}

export async function deleteCvDocument(
  userId: string,
  documentId: string,
): Promise<void> {
  const document = await getDocument(userId, documentId);
  await softDeleteDocument(userId, documentId);
  try {
    await deleteOriginalDocument(userId, document.storagePath);
  } catch (error) {
    console.error("Could not remove original document from storage", {
      documentId,
      error,
    });
  }
}
