import "server-only";

import { randomUUID } from "node:crypto";
import { query, transaction } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import type {
  DocumentArtifactType,
  DocumentLanguage,
  DocumentTemplateId,
  GeneratedContent,
  SourceFactSnapshot,
} from "@/lib/validation/document-generation";

type Row = Record<string, unknown>;

export type GeneratedDocumentStatus = "draft" | "approved" | "archived";
export type GeneratedDocumentOrigin = "ai" | "user_edit";
export type ExportFormat = "pdf" | "docx";

export type GeneratedDocumentRecord = {
  id: string;
  userId: string;
  jobId: string;
  artifactType: DocumentArtifactType;
  language: DocumentLanguage;
  templateId: DocumentTemplateId;
  version: number;
  status: GeneratedDocumentStatus;
  origin: GeneratedDocumentOrigin;
  parentGenerationId: string | null;
  content: GeneratedContent;
  sourceFactIds: string[];
  sourceFacts: SourceFactSnapshot[];
  aiGenerationRunId: string | null;
  provider: string | null;
  model: string | null;
  promptVersion: string;
  inputHash: string;
  warnings: string[];
  unverifiedEdits: boolean;
  approvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type GeneratedDocumentSummary = GeneratedDocumentRecord & {
  jobTitle: string;
  jobEmployer: string;
};

export type GeneratedDocumentExport = {
  id: string;
  userId: string;
  generationId: string;
  format: ExportFormat;
  contentHash: string;
  storagePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  createdAt: Date;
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

function toRecord(row: Row): GeneratedDocumentRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    jobId: String(row.job_id),
    artifactType: String(row.artifact_type) as DocumentArtifactType,
    language: String(row.language) as DocumentLanguage,
    templateId: String(row.template_id) as DocumentTemplateId,
    version: Number(row.version),
    status: String(row.status) as GeneratedDocumentStatus,
    origin: String(row.origin) as GeneratedDocumentOrigin,
    parentGenerationId: asString(row.parent_generation_id),
    content: asJson<GeneratedContent>(row.content, {
      title: "",
      subtitle: null,
      sections: [],
      missingInformation: [],
    }),
    sourceFactIds: asJson<string[]>(row.source_fact_ids, []),
    sourceFacts: asJson<SourceFactSnapshot[]>(row.source_facts, []),
    aiGenerationRunId: asString(row.ai_generation_run_id),
    provider: asString(row.provider),
    model: asString(row.model),
    promptVersion: String(row.prompt_version),
    inputHash: String(row.input_hash),
    warnings: asJson<string[]>(row.warnings, []),
    unverifiedEdits: Boolean(row.unverified_edits),
    approvedAt: row.approved_at ? asDate(row.approved_at) : null,
    createdAt: asDate(row.created_at),
    updatedAt: asDate(row.updated_at),
  };
}

function toSummary(row: Row): GeneratedDocumentSummary {
  return {
    ...toRecord(row),
    jobTitle: asString(row.job_title) ?? "",
    jobEmployer: asString(row.job_employer) ?? "",
  };
}

function toExport(row: Row): GeneratedDocumentExport {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    generationId: String(row.generation_id),
    format: String(row.format) as ExportFormat,
    contentHash: String(row.content_hash),
    storagePath: String(row.storage_path),
    fileName: String(row.file_name),
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes),
    sha256: String(row.sha256),
    createdAt: asDate(row.created_at),
  };
}

const SUMMARY_SELECT = `
  SELECT g.*, j.title AS job_title, j.employer AS job_employer
  FROM generated_documents g
  JOIN jobs j ON j.id = g.job_id AND j.user_id = g.user_id
`;

export async function findGeneratedDocumentByInputHash(input: {
  userId: string;
  jobId: string;
  artifactType: DocumentArtifactType;
  language: DocumentLanguage;
  templateId: DocumentTemplateId;
  inputHash: string;
}): Promise<GeneratedDocumentRecord | null> {
  const { rows } = await query<Row>(
    `SELECT * FROM generated_documents
      WHERE user_id = $1 AND job_id = $2 AND artifact_type = $3
        AND language = $4 AND template_id = $5 AND input_hash = $6
      ORDER BY version DESC LIMIT 1`,
    [
      input.userId,
      input.jobId,
      input.artifactType,
      input.language,
      input.templateId,
      input.inputHash,
    ],
  );
  return rows[0] ? toRecord(rows[0]) : null;
}

export async function getGeneratedDocument(
  userId: string,
  generationId: string,
): Promise<GeneratedDocumentRecord> {
  const { rows } = await query<Row>(
    `SELECT * FROM generated_documents WHERE id = $1 AND user_id = $2`,
    [generationId, userId],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", "Generated document not found.");
  return toRecord(rows[0]);
}

export async function listGeneratedDocuments(
  userId: string,
  filters: {
    jobId?: string;
    artifactType?: DocumentArtifactType;
    limit?: number;
    offset?: number;
  } = {},
): Promise<{ items: GeneratedDocumentSummary[]; total: number }> {
  const conditions = ["g.user_id = $1"];
  const values: unknown[] = [userId];
  function param(value: unknown): string {
    values.push(value);
    return `$${values.length}`;
  }
  if (filters.jobId) conditions.push(`g.job_id = ${param(filters.jobId)}`);
  if (filters.artifactType)
    conditions.push(`g.artifact_type = ${param(filters.artifactType)}`);

  const where = conditions.join(" AND ");
  const limit = param(filters.limit ?? 50);
  const offset = param(filters.offset ?? 0);
  const [items, count] = await Promise.all([
    query<Row>(
      `${SUMMARY_SELECT} WHERE ${where} ORDER BY g.created_at DESC, g.version DESC
       LIMIT ${limit} OFFSET ${offset}`,
      values,
    ),
    query<Row>(
      `SELECT count(*)::int AS total FROM generated_documents g WHERE ${where}`,
      values,
    ),
  ]);

  return {
    items: items.rows.map(toSummary),
    total: Number(count.rows[0]?.total ?? 0),
  };
}

export async function listDocumentVersions(
  userId: string,
  input: {
    jobId: string;
    artifactType: DocumentArtifactType;
    language: DocumentLanguage;
    templateId: DocumentTemplateId;
  },
): Promise<GeneratedDocumentSummary[]> {
  const { rows } = await query<Row>(
    `${SUMMARY_SELECT}
      WHERE g.user_id = $1 AND g.job_id = $2 AND g.artifact_type = $3
        AND g.language = $4 AND g.template_id = $5
      ORDER BY g.version DESC`,
    [userId, input.jobId, input.artifactType, input.language, input.templateId],
  );
  return rows.map(toSummary);
}

export async function createGeneratedDocument(input: {
  userId: string;
  jobId: string;
  artifactType: DocumentArtifactType;
  language: DocumentLanguage;
  templateId: DocumentTemplateId;
  content: GeneratedContent;
  sourceFacts: SourceFactSnapshot[];
  aiGenerationRunId: string | null;
  provider: string | null;
  model: string | null;
  promptVersion: string;
  inputHash: string;
  warnings: string[];
  unverifiedEdits?: boolean;
  origin?: GeneratedDocumentOrigin;
  parentGenerationId?: string | null;
}): Promise<GeneratedDocumentRecord> {
  return transaction(async (client) => {
    const versionRow = await client.query<Row>(
      `SELECT COALESCE(MAX(version), 0) + 1 AS version
       FROM generated_documents
       WHERE user_id = $1 AND job_id = $2 AND artifact_type = $3
         AND language = $4 AND template_id = $5`,
      [input.userId, input.jobId, input.artifactType, input.language, input.templateId],
    );
    const version = Number(versionRow.rows[0]?.version ?? 1);
    const id = randomUUID();
    const { rows } = await client.query<Row>(
      `INSERT INTO generated_documents (
         id, user_id, job_id, artifact_type, language, template_id, version, status,
         origin, parent_generation_id, content, source_fact_ids, source_facts,
         ai_generation_run_id, provider, model, prompt_version, input_hash,
         warnings, unverified_edits
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,'draft',$8,$9,$10::jsonb,$11::jsonb,$12::jsonb,
         $13,$14,$15,$16,$17,$18::jsonb,$19
       ) RETURNING *`,
      [
        id,
        input.userId,
        input.jobId,
        input.artifactType,
        input.language,
        input.templateId,
        version,
        input.origin ?? "ai",
        input.parentGenerationId ?? null,
        JSON.stringify(input.content),
        JSON.stringify(input.sourceFacts.map((fact) => fact.id)),
        JSON.stringify(input.sourceFacts),
        input.aiGenerationRunId,
        input.provider,
        input.model,
        input.promptVersion,
        input.inputHash,
        JSON.stringify(input.warnings),
        input.unverifiedEdits ?? false,
      ],
    );
    await client.query(
      `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id, payload)
       VALUES ($1, 'generated_document.created', 'generated_document', $2, $3::jsonb)`,
      [
        input.userId,
        id,
        JSON.stringify({
          artifactType: input.artifactType,
          language: input.language,
          templateId: input.templateId,
          version,
          origin: input.origin ?? "ai",
        }),
      ],
    );
    return toRecord(rows[0]);
  });
}

export async function createEditedVersion(input: {
  userId: string;
  parent: GeneratedDocumentRecord;
  content: GeneratedContent;
  warnings: string[];
  unverifiedEdits: boolean;
}): Promise<GeneratedDocumentRecord> {
  const { parent } = input;
  const nonce = randomUUID();
  return createGeneratedDocument({
    userId: input.userId,
    jobId: parent.jobId,
    artifactType: parent.artifactType,
    language: parent.language,
    templateId: parent.templateId,
    content: input.content,
    sourceFacts: parent.sourceFacts,
    aiGenerationRunId: null,
    provider: parent.provider,
    model: parent.model,
    promptVersion: parent.promptVersion,
    inputHash: nonce,
    warnings: input.warnings,
    unverifiedEdits: input.unverifiedEdits,
    origin: "user_edit",
    parentGenerationId: parent.id,
  });
}

export async function approveGeneratedDocument(
  userId: string,
  generationId: string,
): Promise<GeneratedDocumentRecord> {
  return transaction(async (client) => {
    const { rows } = await client.query<Row>(
      `UPDATE generated_documents
       SET status = 'approved', approved_at = now(), updated_at = now()
       WHERE id = $1 AND user_id = $2 AND status <> 'archived'
       RETURNING *`,
      [generationId, userId],
    );
    if (!rows[0]) throw new AppError("NOT_FOUND", "Generated document not found.");
    await client.query(
      `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id, payload)
       VALUES ($1, 'generated_document.approved', 'generated_document', $2, $3::jsonb)`,
      [
        userId,
        generationId,
        JSON.stringify({
          version: Number(rows[0].version),
          unverifiedEdits: Boolean(rows[0].unverified_edits),
        }),
      ],
    );
    return toRecord(rows[0]);
  });
}

export async function findExport(
  userId: string,
  generationId: string,
  format: ExportFormat,
  contentHash: string,
): Promise<GeneratedDocumentExport | null> {
  const { rows } = await query<Row>(
    `SELECT * FROM generated_document_exports
      WHERE user_id = $1 AND generation_id = $2 AND format = $3 AND content_hash = $4
      LIMIT 1`,
    [userId, generationId, format, contentHash],
  );
  return rows[0] ? toExport(rows[0]) : null;
}

export async function createExport(input: {
  userId: string;
  generationId: string;
  format: ExportFormat;
  contentHash: string;
  storagePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}): Promise<GeneratedDocumentExport> {
  const id = randomUUID();
  const { rows } = await query<Row>(
    `INSERT INTO generated_document_exports (
       id, user_id, generation_id, format, content_hash, storage_path,
       file_name, mime_type, size_bytes, sha256
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [
      id,
      input.userId,
      input.generationId,
      input.format,
      input.contentHash,
      input.storagePath,
      input.fileName,
      input.mimeType,
      input.sizeBytes,
      input.sha256,
    ],
  );
  return toExport(rows[0]);
}
