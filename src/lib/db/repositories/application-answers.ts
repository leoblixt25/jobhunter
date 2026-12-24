import "server-only";

import { AppError } from "@/lib/errors";
import {
  deterministicId,
  getRow,
  listRows,
  newId,
  nowIso,
  withTransaction,
  type Row,
} from "@/lib/db/firestore";
import type {
  AnswerContent,
  QaSourceFact,
  QuestionCategory,
} from "@/lib/validation/application-qa";

export type AnswerStatus = "draft" | "needs_user_input" | "approved" | "archived";
export type AnswerOrigin = "ai" | "user_edit" | "library";

export type ApplicationAnswerRecord = {
  id: string;
  userId: string;
  jobId: string;
  questionText: string;
  questionKey: string;
  category: QuestionCategory;
  status: AnswerStatus;
  origin: AnswerOrigin;
  version: number;
  parentAnswerId: string | null;
  content: AnswerContent;
  evidenceFactIds: string[];
  sourceFacts: QaSourceFact[];
  missingFacts: string[];
  rationale: string[];
  warnings: string[];
  confidence: number;
  needsUserInput: boolean;
  legalSignificance: boolean;
  aiGenerationRunId: string | null;
  provider: string | null;
  model: string | null;
  promptVersion: string;
  inputHash: string;
  approvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type AnswerLibraryEntry = {
  id: string;
  userId: string;
  questionKey: string;
  questionText: string;
  category: QuestionCategory;
  answerText: string;
  evidenceFactIds: string[];
  sourceFacts: QaSourceFact[];
  answerId: string | null;
  useCount: number;
  createdAt: Date;
  updatedAt: Date;
};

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

function asString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function asDate(value: unknown): Date {
  return new Date(String(value ?? Date.now()));
}

function toAnswer(row: Row): ApplicationAnswerRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    jobId: String(row.job_id),
    questionText: String(row.question_text),
    questionKey: String(row.question_key),
    category: String(row.category) as QuestionCategory,
    status: String(row.status) as AnswerStatus,
    origin: String(row.origin) as AnswerOrigin,
    version: Number(row.version),
    parentAnswerId: asString(row.parent_answer_id),
    content: asJson<AnswerContent>(row.content, {
      text: "",
      evidenceFactIds: [],
      missingFacts: [],
      rationale: [],
    }),
    evidenceFactIds: asJson<string[]>(row.evidence_fact_ids, []),
    sourceFacts: asJson<QaSourceFact[]>(row.source_facts, []),
    missingFacts: asJson<string[]>(row.missing_facts, []),
    rationale: asJson<string[]>(row.rationale, []),
    warnings: asJson<string[]>(row.warnings, []),
    confidence: Number(row.confidence),
    needsUserInput: Boolean(row.needs_user_input),
    legalSignificance: Boolean(row.legal_significance),
    aiGenerationRunId: asString(row.ai_generation_run_id),
    provider: asString(row.provider),
    model: asString(row.model),
    promptVersion: String(row.prompt_version),
    inputHash: String(row.input_hash),
    approvedAt: row.approved_at ? asDate(row.approved_at) : null,
    createdAt: asDate(row.created_at),
    updatedAt: asDate(row.updated_at),
  };
}

function toLibraryEntry(row: Row): AnswerLibraryEntry {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    questionKey: String(row.question_key),
    questionText: String(row.question_text),
    category: String(row.category) as QuestionCategory,
    answerText: String(row.answer_text),
    evidenceFactIds: asJson<string[]>(row.evidence_fact_ids, []),
    sourceFacts: asJson<QaSourceFact[]>(row.source_facts, []),
    answerId: asString(row.answer_id),
    useCount: Number(row.use_count ?? 1),
    createdAt: asDate(row.created_at),
    updatedAt: asDate(row.updated_at),
  };
}

export async function findAnswerByInputHash(input: {
  userId: string;
  jobId: string;
  questionKey: string;
  inputHash: string;
}): Promise<ApplicationAnswerRecord | null> {
  const rows = await listRows(input.userId, "applicationAnswers", {
    where: {
      job_id: input.jobId,
      question_key: input.questionKey,
      input_hash: input.inputHash,
    },
  });
  const sorted = rows.sort((a, b) => {
    const createdCmp = String(b.created_at ?? "").localeCompare(
      String(a.created_at ?? ""),
    );
    if (createdCmp !== 0) return createdCmp;
    return Number(b.version ?? 0) - Number(a.version ?? 0);
  });
  return sorted[0] ? toAnswer(sorted[0]) : null;
}

export async function findLibraryAnswer(
  userId: string,
  questionKey: string,
): Promise<AnswerLibraryEntry | null> {
  const row = await getRow(
    userId,
    "answerLibrary",
    deterministicId("answer_library", userId, questionKey),
  );
  return row ? toLibraryEntry(row) : null;
}

export async function listLibrary(userId: string): Promise<AnswerLibraryEntry[]> {
  const rows = await listRows(userId, "answerLibrary", {
    orderBy: "updated_at",
    direction: "desc",
  });
  return rows.map(toLibraryEntry);
}

export async function getAnswer(
  userId: string,
  answerId: string,
): Promise<ApplicationAnswerRecord> {
  const row = await getRow(userId, "applicationAnswers", answerId);
  if (!row || String(row.user_id) !== userId) {
    throw new AppError("NOT_FOUND", "Answer not found.");
  }
  return toAnswer(row);
}

export async function listAnswers(
  userId: string,
  jobId: string,
): Promise<ApplicationAnswerRecord[]> {
  const rows = await listRows(userId, "applicationAnswers", {
    where: { job_id: jobId },
  });
  const sorted = rows.sort((a, b) => {
    const createdCmp = String(b.created_at ?? "").localeCompare(
      String(a.created_at ?? ""),
    );
    if (createdCmp !== 0) return createdCmp;
    return Number(b.version ?? 0) - Number(a.version ?? 0);
  });
  return sorted.map(toAnswer);
}

export async function createAnswerRecord(input: {
  userId: string;
  jobId: string;
  questionText: string;
  questionKey: string;
  category: QuestionCategory;
  content: AnswerContent;
  sourceFacts: QaSourceFact[];
  missingFacts: string[];
  rationale: string[];
  warnings: string[];
  confidence: number;
  needsUserInput: boolean;
  legalSignificance: boolean;
  aiGenerationRunId: string | null;
  provider: string | null;
  model: string | null;
  promptVersion: string;
  inputHash: string;
  origin?: AnswerOrigin;
  status?: AnswerStatus;
  parentAnswerId?: string | null;
}): Promise<ApplicationAnswerRecord> {
  return withTransaction(async (tx) => {
    const existing = await tx.list(input.userId, "applicationAnswers", {
      where: {
        job_id: input.jobId,
        question_key: input.questionKey,
      },
    });
    const version =
      existing.reduce((max, row) => Math.max(max, Number(row.version ?? 0)), 0) + 1;
    const id = newId();
    const now = nowIso();
    const status = input.status ?? (input.needsUserInput ? "needs_user_input" : "draft");
    const approvedAt = status === "approved" ? now : null;
    const row: Row = {
      id,
      user_id: input.userId,
      job_id: input.jobId,
      question_text: input.questionText,
      question_key: input.questionKey,
      category: input.category,
      status,
      origin: input.origin ?? "ai",
      version,
      parent_answer_id: input.parentAnswerId ?? null,
      content: input.content,
      evidence_fact_ids: input.content.evidenceFactIds,
      source_facts: input.sourceFacts,
      missing_facts: input.missingFacts,
      rationale: input.rationale,
      warnings: input.warnings,
      confidence: input.confidence,
      needs_user_input: input.needsUserInput,
      legal_significance: input.legalSignificance,
      ai_generation_run_id: input.aiGenerationRunId,
      provider: input.provider,
      model: input.model,
      prompt_version: input.promptVersion,
      input_hash: input.inputHash,
      approved_at: approvedAt,
      created_at: now,
      updated_at: now,
    };

    tx.set(input.userId, "applicationAnswers", id, row);
    tx.logAudit(input.userId, "application_answer.created", "application_answer", {
      entityId: id,
      category: input.category,
      version,
      origin: input.origin ?? "ai",
      status,
      needsUserInput: input.needsUserInput,
      legalSignificance: input.legalSignificance,
    });
    return toAnswer(row);
  });
}

export async function createEditedAnswerVersion(input: {
  userId: string;
  parent: ApplicationAnswerRecord;
  content: AnswerContent;
  warnings: string[];
  unverifiedEdits: boolean;
}): Promise<ApplicationAnswerRecord> {
  const { parent } = input;
  return createAnswerRecord({
    userId: input.userId,
    jobId: parent.jobId,
    questionText: parent.questionText,
    questionKey: parent.questionKey,
    category: parent.category,
    content: input.content,
    sourceFacts: parent.sourceFacts,
    missingFacts: parent.missingFacts,
    rationale: parent.rationale,
    warnings: [...parent.warnings, ...input.warnings],
    confidence: input.unverifiedEdits
      ? Math.min(parent.confidence, 0.45)
      : parent.confidence,
    needsUserInput: parent.needsUserInput || input.unverifiedEdits,
    legalSignificance: parent.legalSignificance,
    aiGenerationRunId: null,
    provider: parent.provider,
    model: parent.model,
    promptVersion: parent.promptVersion,
    inputHash: newId(),
    origin: "user_edit",
    parentAnswerId: parent.id,
  });
}

export async function approveAnswer(
  userId: string,
  answerId: string,
): Promise<ApplicationAnswerRecord> {
  return withTransaction(async (tx) => {
    const existing = await tx.get(userId, "applicationAnswers", answerId);
    if (
      !existing ||
      String(existing.user_id) !== userId ||
      existing.status === "archived"
    ) {
      throw new AppError("NOT_FOUND", "Answer not found.");
    }

    const now = nowIso();
    const updated: Row = {
      ...existing,
      status: "approved",
      approved_at: now,
      updated_at: now,
    };
    const answer = toAnswer(updated);
    const libraryId = deterministicId("answer_library", userId, answer.questionKey);
    const existingLibrary = await tx.get(userId, "answerLibrary", libraryId);

    // Writes after reads.
    tx.set(userId, "applicationAnswers", answerId, updated);
    tx.set(userId, "answerLibrary", libraryId, {
      ...(existingLibrary ?? {}),
      id: libraryId,
      user_id: userId,
      question_key: answer.questionKey,
      question_text: answer.questionText,
      category: answer.category,
      answer_text: answer.content.text,
      evidence_fact_ids: answer.content.evidenceFactIds,
      source_facts: answer.sourceFacts,
      answer_id: answer.id,
      use_count: Number(existingLibrary?.use_count ?? 0) + 1,
      created_at: existingLibrary?.created_at ?? now,
      updated_at: now,
    });
    tx.logAudit(userId, "application_answer.approved", "application_answer", {
      entityId: answerId,
      version: answer.version,
      category: answer.category,
      legalSignificance: answer.legalSignificance,
      confidence: answer.confidence,
    });

    return answer;
  });
}
