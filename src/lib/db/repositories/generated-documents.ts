import "server-only";

import {
  deterministicId,
  getRow,
  listRows,
  newId,
  nowIso,
  saveRow,
  withTransaction,
  type Row,
} from "@/lib/db/firestore";
import { AppError } from "@/lib/errors";
import type {
  DocumentArtifactType,
  DocumentLanguage,
  DocumentTemplateId,
  GeneratedContent,
  SourceFactSnapshot,
} from "@/lib/validation/document-generation";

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

async function attachJobSummary(
  userId: string,
  rows: Row[],
): Promise<GeneratedDocumentSummary[]> {
  const jobs = await listRows(userId, "jobs");
  const jobsById = new Map(jobs.map((job) => [String(job.id), job]));
  return rows
    .filter((row) => jobsById.has(String(row.job_id)))
    .map((row) => {
      const job = jobsById.get(String(row.job_id));
      return toSummary({
        ...row,
        job_title: job?.title,
        job_employer: job?.employer,
      });
    });
}

export async function findGeneratedDocumentByInputHash(input: {
  userId: string;
  jobId: string;
  artifactType: DocumentArtifactType;
  language: DocumentLanguage;
  templateId: DocumentTemplateId;
  inputHash: string;
}): Promise<GeneratedDocumentRecord | null> {
  const rows = await listRows(input.userId, "generatedDocuments", {
    where: {
      job_id: input.jobId,
      artifact_type: input.artifactType,
      language: input.language,
      template_id: input.templateId,
      input_hash: input.inputHash,
    },
    orderBy: "version",
    direction: "desc",
    limit: 1,
  });
  return rows[0] ? toRecord(rows[0]) : null;
}

export async function getGeneratedDocument(
  userId: string,
  generationId: string,
): Promise<GeneratedDocumentRecord> {
  const row = await getRow(userId, "generatedDocuments", generationId);
  if (!row) throw new AppError("NOT_FOUND", "Generated document not found.");
  return toRecord(row);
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
  const where: Record<string, unknown> = {};
  if (filters.jobId) where.job_id = filters.jobId;
  if (filters.artifactType) where.artifact_type = filters.artifactType;
  const limit = filters.limit ?? 50;
  const offset = filters.offset ?? 0;

  const [rows, jobs] = await Promise.all([
    listRows(userId, "generatedDocuments", { where }),
    listRows(userId, "jobs"),
  ]);
  const jobsById = new Map(jobs.map((job) => [String(job.id), job]));
  const joined: Row[] = rows
    .filter((row) => jobsById.has(String(row.job_id)))
    .map((row) => ({
      ...row,
      job_title: jobsById.get(String(row.job_id))?.title,
      job_employer: jobsById.get(String(row.job_id))?.employer,
    }));
  joined.sort((a, b) => {
    const created = String(b.created_at ?? "").localeCompare(String(a.created_at ?? ""));
    if (created !== 0) return created;
    return Number(b.version ?? 0) - Number(a.version ?? 0);
  });
  const items = joined.slice(offset, offset + limit).map(toSummary);
  return { items, total: rows.length };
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
  const rows = await listRows(userId, "generatedDocuments", {
    where: {
      job_id: input.jobId,
      artifact_type: input.artifactType,
      language: input.language,
      template_id: input.templateId,
    },
    orderBy: "version",
    direction: "desc",
  });
  return attachJobSummary(userId, rows);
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
  return withTransaction(async (tx) => {
    const existing = await tx.list(input.userId, "generatedDocuments", {
      where: {
        job_id: input.jobId,
        artifact_type: input.artifactType,
        language: input.language,
        template_id: input.templateId,
      },
    });
    const version =
      existing.reduce((max, row) => Math.max(max, Number(row.version ?? 0)), 0) + 1;
    const id = newId();
    const now = nowIso();
    const row: Row = {
      user_id: input.userId,
      job_id: input.jobId,
      artifact_type: input.artifactType,
      language: input.language,
      template_id: input.templateId,
      version,
      status: "draft",
      origin: input.origin ?? "ai",
      parent_generation_id: input.parentGenerationId ?? null,
      content: input.content,
      source_fact_ids: input.sourceFacts.map((fact) => fact.id),
      source_facts: input.sourceFacts,
      ai_generation_run_id: input.aiGenerationRunId,
      provider: input.provider,
      model: input.model,
      prompt_version: input.promptVersion,
      input_hash: input.inputHash,
      warnings: input.warnings,
      unverified_edits: input.unverifiedEdits ?? false,
      approved_at: null,
      created_at: now,
      updated_at: now,
    };

    tx.set(input.userId, "generatedDocuments", id, row);
    tx.logAudit(input.userId, "generated_document.created", "generated_document", {
      entity_id: id,
      artifactType: input.artifactType,
      language: input.language,
      templateId: input.templateId,
      version,
      origin: input.origin ?? "ai",
    });
    return toRecord({ ...row, id });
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
  const nonce = newId();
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
  return withTransaction(async (tx) => {
    const existing = await tx.get(userId, "generatedDocuments", generationId);
    if (!existing || existing.status === "archived") {
      throw new AppError("NOT_FOUND", "Generated document not found.");
    }
    const approvedAt = nowIso();
    const patch = { status: "approved", approved_at: approvedAt, updated_at: approvedAt };
    tx.update(userId, "generatedDocuments", generationId, patch);
    tx.logAudit(userId, "generated_document.approved", "generated_document", {
      entity_id: generationId,
      version: Number(existing.version),
      unverifiedEdits: Boolean(existing.unverified_edits),
    });
    return toRecord({ ...existing, ...patch });
  });
}

export async function findExport(
  userId: string,
  generationId: string,
  format: ExportFormat,
  contentHash: string,
): Promise<GeneratedDocumentExport | null> {
  const rows = await listRows(userId, "generatedDocumentExports", {
    where: {
      generation_id: generationId,
      format,
      content_hash: contentHash,
    },
    limit: 1,
  });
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
  const id = deterministicId(
    input.userId,
    input.generationId,
    input.format,
    input.contentHash,
  );
  const row = await saveRow(input.userId, "generatedDocumentExports", id, {
    user_id: input.userId,
    generation_id: input.generationId,
    format: input.format,
    content_hash: input.contentHash,
    storage_path: input.storagePath,
    file_name: input.fileName,
    mime_type: input.mimeType,
    size_bytes: input.sizeBytes,
    sha256: input.sha256,
  });
  return toExport(row);
}
