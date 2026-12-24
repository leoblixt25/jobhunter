import "server-only";

import {
  appendAuditEvent,
  deterministicId,
  getRow,
  listRows,
  newId,
  nowIso,
  patchRow,
  removeRow,
  saveRow,
  withTransaction,
  type Row,
} from "@/lib/db/firestore";
import type {
  CareerFact,
  CareerFactWithSource,
  FactCategory,
  FactEditInput,
} from "@/lib/career/fact-schema";
import { AppError } from "@/lib/errors";

export type DocumentRecord = {
  id: string;
  userId: string;
  kind: "cv_upload" | "other";
  source: "user_upload";
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  sha256: string | null;
  status: "uploaded" | "processing" | "ready" | "failed" | "deleted";
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type DocumentSummary = DocumentRecord & {
  extractionStatus: string | null;
  factCount: number;
  verifiedFactCount: number;
};

export type ExtractionRecord = {
  id: string;
  userId: string;
  documentId: string;
  aiGenerationRunId: string | null;
  status: "pending" | "completed" | "failed" | "needs_review" | "applied";
  model: string | null;
  promptVersion: string;
  inputHash: string | null;
  extractedData: Record<string, unknown>;
  warnings: string[];
  rawText: string | null;
  errorMessage: string | null;
  createdAt: Date;
  completedAt: Date | null;
};

function asString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function asJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

function asDate(value: unknown): Date {
  return new Date(String(value ?? Date.now()));
}

function toDocument(row: Row): DocumentRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    kind: "cv_upload",
    source: "user_upload",
    fileName: String(row.file_name),
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes),
    storagePath: String(row.storage_path),
    sha256: asString(row.sha256),
    status: String(row.status) as DocumentRecord["status"],
    errorMessage: asString(row.error_message),
    createdAt: asDate(row.created_at),
    updatedAt: asDate(row.updated_at),
  };
}

function toExtraction(row: Row): ExtractionRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    documentId: String(row.document_id),
    aiGenerationRunId: asString(row.ai_generation_run_id),
    status: String(row.status) as ExtractionRecord["status"],
    model: asString(row.model),
    promptVersion: String(row.prompt_version),
    inputHash: asString(row.input_hash),
    extractedData: asJson<Record<string, unknown>>(row.extracted_data, {}),
    warnings: asJson<string[]>(row.warnings, []),
    rawText: asString(row.raw_text),
    errorMessage: asString(row.error_message),
    createdAt: asDate(row.created_at),
    completedAt: row.completed_at ? asDate(row.completed_at) : null,
  };
}

function toFact(row: Row): CareerFactWithSource {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    documentId: String(row.document_id),
    extractionId: String(row.extraction_id),
    dedupeKey: String(row.dedupe_key),
    category: String(row.category) as FactCategory,
    description: String(row.description),
    attributes: asJson<Record<string, unknown>>(row.attributes, {}),
    extractionConfidence: Number(row.extraction_confidence),
    verificationStatus: String(
      row.verification_status,
    ) as CareerFact["verificationStatus"],
    confirmationStatus: String(
      row.confirmation_status,
    ) as CareerFact["confirmationStatus"],
    confirmedAt: row.confirmed_at ? asDate(row.confirmed_at) : null,
    createdBy: String(row.created_by) as CareerFact["createdBy"],
    createdAt: asDate(row.created_at),
    updatedAt: asDate(row.updated_at),
    sourceDocumentName: String(row.source_document_name ?? ""),
  };
}

async function attachSourceDocumentName(
  userId: string,
  facts: Row[],
  excludeDeletedDocuments: boolean,
): Promise<CareerFactWithSource[]> {
  const documents = await listRows(userId, "documents");
  const documentsById = new Map(
    documents.map((document) => [String(document.id), document]),
  );
  return facts
    .filter((fact) => {
      const document = documentsById.get(String(fact.document_id));
      if (!document) return false;
      return !excludeDeletedDocuments || !document.deleted_at;
    })
    .map((fact) =>
      toFact({
        ...fact,
        source_document_name: String(
          documentsById.get(String(fact.document_id))?.file_name ?? "",
        ),
      }),
    );
}

export async function createDocumentRecord(input: {
  id: string;
  userId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  sha256: string;
}): Promise<DocumentRecord> {
  const row = await saveRow(input.userId, "documents", input.id, {
    user_id: input.userId,
    kind: "cv_upload",
    source: "user_upload",
    file_name: input.fileName,
    mime_type: input.mimeType,
    size_bytes: input.sizeBytes,
    storage_path: input.storagePath,
    sha256: input.sha256,
    status: "uploaded",
    error_message: null,
    deleted_at: null,
  });
  return toDocument(row);
}

export async function listDocuments(userId: string): Promise<DocumentSummary[]> {
  const [documents, extractions, facts] = await Promise.all([
    listRows(userId, "documents", {
      where: { deleted_at: null },
      orderBy: "created_at",
      direction: "desc",
    }),
    listRows(userId, "documentExtractions", {
      orderBy: "created_at",
      direction: "desc",
    }),
    listRows(userId, "careerFacts"),
  ]);

  const extractionStatusByDocument = new Map<string, string | null>();
  for (const extraction of extractions) {
    const documentId = String(extraction.document_id);
    if (!extractionStatusByDocument.has(documentId)) {
      extractionStatusByDocument.set(documentId, asString(extraction.status));
    }
  }

  const factCountsByDocument = new Map<string, { total: number; verified: number }>();
  for (const fact of facts) {
    const documentId = String(fact.document_id);
    const counts = factCountsByDocument.get(documentId) ?? {
      total: 0,
      verified: 0,
    };
    counts.total += 1;
    if (
      fact.verification_status === "verified" &&
      fact.confirmation_status === "confirmed"
    ) {
      counts.verified += 1;
    }
    factCountsByDocument.set(documentId, counts);
  }

  return documents.map((row) => {
    const counts = factCountsByDocument.get(String(row.id));
    return {
      ...toDocument(row),
      extractionStatus: extractionStatusByDocument.get(String(row.id)) ?? null,
      factCount: counts?.total ?? 0,
      verifiedFactCount: counts?.verified ?? 0,
    };
  });
}

export async function getDocument(
  userId: string,
  documentId: string,
): Promise<DocumentRecord> {
  const row = await getRow(userId, "documents", documentId);
  if (!row || row.deleted_at) {
    throw new AppError("NOT_FOUND", "Document not found.");
  }
  return toDocument(row);
}

export async function updateDocumentStatus(
  userId: string,
  documentId: string,
  status: DocumentRecord["status"],
  errorMessage?: string | null,
): Promise<void> {
  const existing = await getRow(userId, "documents", documentId);
  if (!existing || existing.deleted_at) {
    throw new AppError("NOT_FOUND", "Document not found.");
  }
  await patchRow(userId, "documents", documentId, {
    status,
    error_message: errorMessage ?? null,
  });
}

export async function softDeleteDocument(
  userId: string,
  documentId: string,
): Promise<void> {
  await withTransaction(async (tx) => {
    const document = await tx.get(userId, "documents", documentId);
    if (!document || document.deleted_at) {
      throw new AppError("NOT_FOUND", "Document not found.");
    }

    tx.update(userId, "documents", documentId, {
      status: "deleted",
      deleted_at: nowIso(),
    });
    tx.logAudit(userId, "document.deleted", "document", {
      entity_id: documentId,
    });
  });
}

export async function createAiRun(input: {
  userId: string;
  flowName: string;
  provider: string;
  model: string;
  promptVersion: string;
  inputSummary: string;
}): Promise<string> {
  const id = newId();
  await saveRow(input.userId, "aiGenerationRuns", id, {
    user_id: input.userId,
    flow_name: input.flowName,
    provider: input.provider,
    model: input.model,
    prompt_version: input.promptVersion,
    status: "running",
    input_summary: input.inputSummary,
    error_message: null,
    started_at: nowIso(),
    completed_at: null,
  });
  return id;
}

export async function completeAiRun(
  userId: string,
  runId: string,
  status: "succeeded" | "failed",
  errorMessage?: string,
): Promise<void> {
  await patchRow(userId, "aiGenerationRuns", runId, {
    status,
    error_message: errorMessage ?? null,
    completed_at: nowIso(),
  });
}

export async function createExtraction(input: {
  userId: string;
  documentId: string;
  aiGenerationRunId: string;
  promptVersion: string;
  inputHash: string;
}): Promise<ExtractionRecord> {
  const id = newId();
  const row = await saveRow(input.userId, "documentExtractions", id, {
    user_id: input.userId,
    document_id: input.documentId,
    ai_generation_run_id: input.aiGenerationRunId,
    status: "pending",
    model: null,
    prompt_version: input.promptVersion,
    input_hash: input.inputHash,
    extracted_data: {},
    warnings: [],
    raw_text: null,
    error_message: null,
    completed_at: null,
  });
  return toExtraction(row);
}

export async function completeExtraction(
  userId: string,
  extractionId: string,
  input: {
    status: ExtractionRecord["status"];
    model: string;
    extractedData: unknown;
    warnings: string[];
    rawText: string;
    errorMessage?: string;
  },
): Promise<ExtractionRecord> {
  const row = await patchRow(userId, "documentExtractions", extractionId, {
    status: input.status,
    model: input.model,
    extracted_data: input.extractedData,
    warnings: input.warnings,
    raw_text: input.rawText,
    error_message: input.errorMessage ?? null,
    completed_at: nowIso(),
  });
  if (!row) throw new AppError("NOT_FOUND", "Extraction not found.");
  return toExtraction(row);
}

export async function getLatestExtraction(
  userId: string,
  documentId: string,
): Promise<ExtractionRecord | null> {
  const rows = await listRows(userId, "documentExtractions", {
    where: { document_id: documentId },
    orderBy: "created_at",
    direction: "desc",
    limit: 1,
  });
  return rows[0] ? toExtraction(rows[0]) : null;
}

export async function markExtractionApplied(
  userId: string,
  extractionId: string,
): Promise<void> {
  const existing = await getRow(userId, "documentExtractions", extractionId);
  if (!existing) return;
  await patchRow(userId, "documentExtractions", extractionId, {
    status: "applied",
    completed_at: existing.completed_at ?? nowIso(),
  });
}

export async function insertFacts(
  userId: string,
  documentId: string,
  extractionId: string,
  facts: Array<{
    category: FactCategory;
    description: string;
    attributes: Record<string, unknown>;
    extractionConfidence: number;
    dedupeKey: string;
  }>,
): Promise<CareerFactWithSource[]> {
  await withTransaction(async (tx) => {
    const pending: Array<{
      id: string;
      fact: (typeof facts)[number];
    }> = [];
    const seen = new Set<string>();
    for (const fact of facts) {
      const id = deterministicId(userId, documentId, fact.dedupeKey);
      if (seen.has(id)) continue;
      seen.add(id);
      if (!(await tx.get(userId, "careerFacts", id))) {
        pending.push({ id, fact });
      }
    }

    for (const { id, fact } of pending) {
      tx.set(userId, "careerFacts", id, {
        user_id: userId,
        document_id: documentId,
        extraction_id: extractionId,
        dedupe_key: fact.dedupeKey,
        category: fact.category,
        description: fact.description,
        attributes: fact.attributes,
        extraction_confidence: fact.extractionConfidence,
        verification_status: "unverified",
        confirmation_status: "pending",
        confirmed_at: null,
        created_by: "ai",
      });
    }
  });
  return listFactsForDocument(userId, documentId);
}

export async function listFactsForDocument(
  userId: string,
  documentId: string,
): Promise<CareerFactWithSource[]> {
  const facts = await listRows(userId, "careerFacts", {
    where: { document_id: documentId },
  });
  facts.sort((a, b) => {
    const created = String(a.created_at ?? "").localeCompare(String(b.created_at ?? ""));
    return created !== 0 ? created : String(a.id).localeCompare(String(b.id));
  });
  return attachSourceDocumentName(userId, facts, false);
}

export async function listAllFacts(userId: string): Promise<CareerFactWithSource[]> {
  const facts = await listRows(userId, "careerFacts");
  facts.sort((a, b) => {
    const status = String(a.verification_status ?? "").localeCompare(
      String(b.verification_status ?? ""),
    );
    if (status !== 0) return status;
    return String(b.created_at ?? "").localeCompare(String(a.created_at ?? ""));
  });
  return attachSourceDocumentName(userId, facts, true);
}

export async function listVerifiedFacts(userId: string): Promise<CareerFactWithSource[]> {
  const facts = await listRows(userId, "careerFacts", {
    where: {
      verification_status: "verified",
      confirmation_status: "confirmed",
    },
    orderBy: "created_at",
    direction: "desc",
  });
  return attachSourceDocumentName(userId, facts, true);
}

export async function countVerifiedFacts(userId: string): Promise<number> {
  const [facts, documents] = await Promise.all([
    listRows(userId, "careerFacts", {
      where: {
        verification_status: "verified",
        confirmation_status: "confirmed",
      },
    }),
    listRows(userId, "documents"),
  ]);
  const activeDocumentIds = new Set(
    documents
      .filter((document) => !document.deleted_at)
      .map((document) => String(document.id)),
  );
  return facts.filter((fact) => activeDocumentIds.has(String(fact.document_id))).length;
}

export async function getFact(
  userId: string,
  factId: string,
): Promise<CareerFactWithSource> {
  const fact = await getRow(userId, "careerFacts", factId);
  if (!fact) throw new AppError("NOT_FOUND", "Career fact not found.");
  const document = await getRow(userId, "documents", String(fact.document_id));
  if (!document) throw new AppError("NOT_FOUND", "Career fact not found.");
  return toFact({
    ...fact,
    source_document_name: String(document.file_name ?? ""),
  });
}

export async function updateFact(
  userId: string,
  factId: string,
  input: FactEditInput,
): Promise<CareerFactWithSource> {
  const existing = await getRow(userId, "careerFacts", factId);
  if (!existing) throw new AppError("NOT_FOUND", "Career fact not found.");

  const patch: Row = {};
  if (input.description !== undefined) patch.description = input.description;
  if (input.category !== undefined) patch.category = input.category;
  if (input.decision === "confirm") {
    patch.verification_status = "verified";
    patch.confirmation_status = "confirmed";
    patch.confirmed_at = nowIso();
  }
  if (input.decision === "reject") {
    patch.verification_status = "rejected";
    patch.confirmation_status = "rejected";
    patch.confirmed_at = null;
  }

  await patchRow(userId, "careerFacts", factId, patch);
  await appendAuditEvent(userId, "career_fact.reviewed", "career_fact", {
    entity_id: factId,
    decision: input.decision ?? "edited",
  });
  return getFact(userId, factId);
}

export async function deleteFact(userId: string, factId: string): Promise<void> {
  const existing = await getRow(userId, "careerFacts", factId);
  if (!existing) throw new AppError("NOT_FOUND", "Career fact not found.");
  await removeRow(userId, "careerFacts", factId);
}
