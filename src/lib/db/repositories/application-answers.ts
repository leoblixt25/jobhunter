import "server-only";

import { randomUUID } from "node:crypto";
import { query, transaction } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import type {
  AnswerContent,
  QaSourceFact,
  QuestionCategory,
} from "@/lib/validation/application-qa";

type Row = Record<string, unknown>;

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
  const { rows } = await query<Row>(
    `SELECT * FROM application_answers
      WHERE user_id = $1 AND job_id = $2 AND question_key = $3 AND input_hash = $4
      ORDER BY version DESC LIMIT 1`,
    [input.userId, input.jobId, input.questionKey, input.inputHash],
  );
  return rows[0] ? toAnswer(rows[0]) : null;
}

export async function findLibraryAnswer(
  userId: string,
  questionKey: string,
): Promise<AnswerLibraryEntry | null> {
  const { rows } = await query<Row>(
    `SELECT * FROM answer_library WHERE user_id = $1 AND question_key = $2`,
    [userId, questionKey],
  );
  return rows[0] ? toLibraryEntry(rows[0]) : null;
}

export async function listLibrary(userId: string): Promise<AnswerLibraryEntry[]> {
  const { rows } = await query<Row>(
    `SELECT * FROM answer_library WHERE user_id = $1 ORDER BY updated_at DESC`,
    [userId],
  );
  return rows.map(toLibraryEntry);
}

export async function getAnswer(
  userId: string,
  answerId: string,
): Promise<ApplicationAnswerRecord> {
  const { rows } = await query<Row>(
    `SELECT * FROM application_answers WHERE id = $1 AND user_id = $2`,
    [answerId, userId],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", "Answer not found.");
  return toAnswer(rows[0]);
}

export async function listAnswers(
  userId: string,
  jobId: string,
): Promise<ApplicationAnswerRecord[]> {
  const { rows } = await query<Row>(
    `SELECT * FROM application_answers
      WHERE user_id = $1 AND job_id = $2
      ORDER BY created_at DESC, version DESC`,
    [userId, jobId],
  );
  return rows.map(toAnswer);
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
  return transaction(async (client) => {
    const versionRow = await client.query<Row>(
      `SELECT COALESCE(MAX(version), 0) + 1 AS version
       FROM application_answers
       WHERE user_id = $1 AND job_id = $2 AND question_key = $3`,
      [input.userId, input.jobId, input.questionKey],
    );
    const version = Number(versionRow.rows[0]?.version ?? 1);
    const id = randomUUID();
    const status = input.status ?? (input.needsUserInput ? "needs_user_input" : "draft");
    const approvedAt = status === "approved" ? new Date() : null;
    const { rows } = await client.query<Row>(
      `INSERT INTO application_answers (
         id, user_id, job_id, question_text, question_key, category, status, origin,
         version, parent_answer_id, content, evidence_fact_ids, source_facts,
         missing_facts, rationale, warnings, confidence, needs_user_input,
         legal_significance, ai_generation_run_id, provider, model, prompt_version,
         input_hash, approved_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13::jsonb,
         $14::jsonb,$15::jsonb,$16::jsonb,$17,$18,$19,$20,$21,$22,$23,$24,$25
       ) RETURNING *`,
      [
        id,
        input.userId,
        input.jobId,
        input.questionText,
        input.questionKey,
        input.category,
        status,
        input.origin ?? "ai",
        version,
        input.parentAnswerId ?? null,
        JSON.stringify(input.content),
        JSON.stringify(input.content.evidenceFactIds),
        JSON.stringify(input.sourceFacts),
        JSON.stringify(input.missingFacts),
        JSON.stringify(input.rationale),
        JSON.stringify(input.warnings),
        input.confidence,
        input.needsUserInput,
        input.legalSignificance,
        input.aiGenerationRunId,
        input.provider,
        input.model,
        input.promptVersion,
        input.inputHash,
        approvedAt,
      ],
    );
    await client.query(
      `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id, payload)
       VALUES ($1, 'application_answer.created', 'application_answer', $2, $3::jsonb)`,
      [
        input.userId,
        id,
        JSON.stringify({
          category: input.category,
          version,
          origin: input.origin ?? "ai",
          status,
          needsUserInput: input.needsUserInput,
          legalSignificance: input.legalSignificance,
        }),
      ],
    );
    return toAnswer(rows[0]);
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
    inputHash: randomUUID(),
    origin: "user_edit",
    parentAnswerId: parent.id,
  });
}

export async function approveAnswer(
  userId: string,
  answerId: string,
): Promise<ApplicationAnswerRecord> {
  return transaction(async (client) => {
    const { rows } = await client.query<Row>(
      `UPDATE application_answers
       SET status = 'approved', approved_at = now(), updated_at = now()
       WHERE id = $1 AND user_id = $2 AND status <> 'archived'
       RETURNING *`,
      [answerId, userId],
    );
    if (!rows[0]) throw new AppError("NOT_FOUND", "Answer not found.");
    const answer = toAnswer(rows[0]);

    await client.query(
      `INSERT INTO answer_library (
         id, user_id, question_key, question_text, category, answer_text,
         evidence_fact_ids, source_facts, answer_id, use_count
       ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,1)
       ON CONFLICT (user_id, question_key) DO UPDATE SET
         question_text = EXCLUDED.question_text,
         category = EXCLUDED.category,
         answer_text = EXCLUDED.answer_text,
         evidence_fact_ids = EXCLUDED.evidence_fact_ids,
         source_facts = EXCLUDED.source_facts,
         answer_id = EXCLUDED.answer_id,
         use_count = answer_library.use_count + 1,
         updated_at = now()`,
      [
        randomUUID(),
        userId,
        answer.questionKey,
        answer.questionText,
        answer.category,
        answer.content.text,
        JSON.stringify(answer.content.evidenceFactIds),
        JSON.stringify(answer.sourceFacts),
        answer.id,
      ],
    );

    await client.query(
      `INSERT INTO audit_events (user_id, event_type, entity_type, entity_id, payload)
       VALUES ($1, 'application_answer.approved', 'application_answer', $2, $3::jsonb)`,
      [
        userId,
        answerId,
        JSON.stringify({
          version: answer.version,
          category: answer.category,
          legalSignificance: answer.legalSignificance,
          confidence: answer.confidence,
        }),
      ],
    );
    return answer;
  });
}
