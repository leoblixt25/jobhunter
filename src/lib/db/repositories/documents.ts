import "server-only";

import { randomUUID } from "node:crypto";
import { query, transaction } from "@/lib/db/client";
import type {
  CareerFact,
  CareerFactWithSource,
  FactCategory,
  FactEditInput,
} from "@/lib/career/fact-schema";
import { AppError } from "@/lib/errors";

type Row = Record<string, unknown>;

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

const FACT_SELECT = `
  SELECT f.*, d.file_name AS source_document_name
  FROM career_facts f
  JOIN documents d ON d.id = f.document_id
`;

export async function createDocumentRecord(input: {
  id: string;
  userId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  sha256: string;
}): Promise<DocumentRecord> {
  const { rows } = await query<Row>(
    `INSERT INTO documents (id, user_id, file_name, mime_type, size_bytes, storage_path, sha256, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'uploaded')
     RETURNING *`,
    [
      input.id,
      input.userId,
      input.fileName,
      input.mimeType,
      input.sizeBytes,
      input.storagePath,
      input.sha256,
    ],
  );
  return toDocument(rows[0]);
}

export async function listDocuments(userId: string): Promise<DocumentSummary[]> {
  const { rows } = await query<Row>(
    `SELECT d.*, e.status AS extraction_status,
            (SELECT count(*) FROM career_facts f WHERE f.document_id = d.id) AS fact_count,
            (SELECT count(*) FROM career_facts f
              WHERE f.document_id = d.id
                AND f.verification_status = 'verified'
                AND f.confirmation_status = 'confirmed') AS verified_fact_count
     FROM documents d
     LEFT JOIN LATERAL (
       SELECT status FROM document_extractions
       WHERE document_id = d.id ORDER BY created_at DESC LIMIT 1
     ) e ON true
     WHERE d.user_id = $1 AND d.deleted_at IS NULL
     ORDER BY d.created_at DESC`,
    [userId],
  );
  return rows.map((row) => ({
    ...toDocument(row),
    extractionStatus: asString(row.extraction_status),
    factCount: Number(row.fact_count ?? 0),
    verifiedFactCount: Number(row.verified_fact_count ?? 0),
  }));
}

export async function getDocument(
  userId: string,
  documentId: string,
): Promise<DocumentRecord> {
  const { rows } = await query<Row>(
    `SELECT * FROM documents WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
    [documentId, userId],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", "Document not found.");
  return toDocument(rows[0]);
}

export async function updateDocumentStatus(
  userId: string,
  documentId: string,
  status: DocumentRecord["status"],
  errorMessage?: string | null,
): Promise<void> {
  const { rowCount } = await query(
    `UPDATE documents SET status = $3, error_message = $4, updated_at = now()
     WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
    [documentId, userId, status, errorMessage ?? null],
  );
  if (!rowCount) throw new AppError("NOT_FOUND", "Document not found.");
}

export async function softDeleteDocument(
  userId: string,
  documentId: string,
): Promise<void> {
  await transaction(async (client) => {
    const { rowCount } = await client.query(
      `UPDATE documents SET status = 'deleted', deleted_at = now(), updated_at = now()
       WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
      [documentId, userId],
    );
    if (!rowCount) throw new AppError("NOT_FOUND", "Document not found.");
    await client.query(
      `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id, payload)
       VALUES ($1, 'document.deleted', 'document', $2, $3::jsonb)`,
      [userId, documentId, JSON.stringify({})],
    );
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
  const id = randomUUID();
  await query(
    `INSERT INTO ai_generation_runs (id, user_id, flow_name, provider, model, prompt_version, input_summary)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      id,
      input.userId,
      input.flowName,
      input.provider,
      input.model,
      input.promptVersion,
      input.inputSummary,
    ],
  );
  return id;
}

export async function completeAiRun(
  userId: string,
  runId: string,
  status: "succeeded" | "failed",
  errorMessage?: string,
): Promise<void> {
  await query(
    `UPDATE ai_generation_runs SET status = $3, error_message = $4, completed_at = now()
     WHERE id = $1 AND user_id = $2`,
    [runId, userId, status, errorMessage ?? null],
  );
}

export async function createExtraction(input: {
  userId: string;
  documentId: string;
  aiGenerationRunId: string;
  promptVersion: string;
  inputHash: string;
}): Promise<ExtractionRecord> {
  const id = randomUUID();
  const { rows } = await query<Row>(
    `INSERT INTO document_extractions
       (id, user_id, document_id, ai_generation_run_id, prompt_version, input_hash, status)
     VALUES ($1,$2,$3,$4,$5,$6,'pending')
     RETURNING *`,
    [
      id,
      input.userId,
      input.documentId,
      input.aiGenerationRunId,
      input.promptVersion,
      input.inputHash,
    ],
  );
  return toExtraction(rows[0]);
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
  const { rows } = await query<Row>(
    `UPDATE document_extractions SET
       status = $3, model = $4, extracted_data = $5::jsonb, warnings = $6::jsonb,
       raw_text = $7, error_message = $8, completed_at = now()
     WHERE id = $1 AND user_id = $2
     RETURNING *`,
    [
      extractionId,
      userId,
      input.status,
      input.model,
      JSON.stringify(input.extractedData),
      JSON.stringify(input.warnings),
      input.rawText,
      input.errorMessage ?? null,
    ],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", "Extraction not found.");
  return toExtraction(rows[0]);
}

export async function getLatestExtraction(
  userId: string,
  documentId: string,
): Promise<ExtractionRecord | null> {
  const { rows } = await query<Row>(
    `SELECT * FROM document_extractions
     WHERE user_id = $1 AND document_id = $2 ORDER BY created_at DESC LIMIT 1`,
    [userId, documentId],
  );
  return rows[0] ? toExtraction(rows[0]) : null;
}

export async function markExtractionApplied(
  userId: string,
  extractionId: string,
): Promise<void> {
  await query(
    `UPDATE document_extractions SET status = 'applied', completed_at = coalesce(completed_at, now())
     WHERE id = $1 AND user_id = $2`,
    [extractionId, userId],
  );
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
  await transaction(async (client) => {
    for (const fact of facts) {
      await client.query(
        `INSERT INTO career_facts
           (user_id, document_id, extraction_id, dedupe_key, category, description,
            attributes, extraction_confidence)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)
         ON CONFLICT (user_id, document_id, dedupe_key) DO NOTHING`,
        [
          userId,
          documentId,
          extractionId,
          fact.dedupeKey,
          fact.category,
          fact.description,
          JSON.stringify(fact.attributes),
          fact.extractionConfidence,
        ],
      );
    }
  });
  return listFactsForDocument(userId, documentId);
}

export async function listFactsForDocument(
  userId: string,
  documentId: string,
): Promise<CareerFactWithSource[]> {
  const { rows } = await query<Row>(
    `${FACT_SELECT} WHERE f.user_id = $1 AND f.document_id = $2
     ORDER BY f.created_at ASC, f.id ASC`,
    [userId, documentId],
  );
  return rows.map(toFact);
}

export async function listAllFacts(userId: string): Promise<CareerFactWithSource[]> {
  const { rows } = await query<Row>(
    `${FACT_SELECT}
     WHERE f.user_id = $1 AND d.deleted_at IS NULL
     ORDER BY f.verification_status, f.created_at DESC`,
    [userId],
  );
  return rows.map(toFact);
}

export async function listVerifiedFacts(userId: string): Promise<CareerFactWithSource[]> {
  const { rows } = await query<Row>(
    `${FACT_SELECT}
      WHERE f.user_id = $1 AND d.deleted_at IS NULL
        AND f.verification_status = 'verified' AND f.confirmation_status = 'confirmed'
      ORDER BY f.created_at DESC`,
    [userId],
  );
  return rows.map(toFact);
}

export async function countVerifiedFacts(userId: string): Promise<number> {
  const { rows } = await query<Row>(
    `SELECT count(*)::int AS total
     FROM career_facts f JOIN documents d ON d.id = f.document_id
     WHERE f.user_id = $1 AND d.deleted_at IS NULL
       AND f.verification_status = 'verified' AND f.confirmation_status = 'confirmed'`,
    [userId],
  );
  return Number(rows[0]?.total ?? 0);
}

export async function getFact(
  userId: string,
  factId: string,
): Promise<CareerFactWithSource> {
  const { rows } = await query<Row>(`${FACT_SELECT} WHERE f.id = $1 AND f.user_id = $2`, [
    factId,
    userId,
  ]);
  if (!rows[0]) throw new AppError("NOT_FOUND", "Career fact not found.");
  return toFact(rows[0]);
}

export async function updateFact(
  userId: string,
  factId: string,
  input: FactEditInput,
): Promise<CareerFactWithSource> {
  const sets: string[] = [];
  const values: unknown[] = [];

  function addSet(fragment: string, value: unknown): void {
    values.push(value);
    sets.push(`${fragment} $${values.length}`);
  }

  if (input.description !== undefined) addSet("description =", input.description);
  if (input.category !== undefined) addSet("category =", input.category);
  if (input.decision === "confirm") {
    sets.push("verification_status = 'verified'");
    sets.push("confirmation_status = 'confirmed'");
    sets.push("confirmed_at = now()");
  }
  if (input.decision === "reject") {
    sets.push("verification_status = 'rejected'");
    sets.push("confirmation_status = 'rejected'");
    sets.push("confirmed_at = NULL");
  }
  sets.push("updated_at = now()");

  values.push(factId, userId);
  const { rowCount } = await query(
    `UPDATE career_facts SET ${sets.join(", ")} WHERE id = $${values.length - 1} AND user_id = $${values.length}`,
    values,
  );
  if (!rowCount) throw new AppError("NOT_FOUND", "Career fact not found.");

  await query(
    `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id, payload)
     VALUES ($1, 'career_fact.reviewed', 'career_fact', $2, $3::jsonb)`,
    [userId, factId, JSON.stringify({ decision: input.decision ?? "edited" })],
  );
  return getFact(userId, factId);
}

export async function deleteFact(userId: string, factId: string): Promise<void> {
  const { rowCount } = await query(
    `DELETE FROM career_facts WHERE id = $1 AND user_id = $2`,
    [factId, userId],
  );
  if (!rowCount) throw new AppError("NOT_FOUND", "Career fact not found.");
}
