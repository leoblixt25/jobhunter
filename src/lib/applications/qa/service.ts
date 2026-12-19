import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { getServerEnv } from "@/env";
import { getAIProvider } from "@/lib/ai";
import {
  APPLICATION_QA_PROMPT_VERSION,
  selectAnswerEvidence,
} from "@/lib/ai/answer-application-questions";
import {
  classifyQuestion,
  composeAnswer,
  createAnswerInputHash,
  detectConflicts,
  detectLegalSignificance,
  questionKey,
  validateAnswerGrounding,
  type AnswerJobContext,
} from "@/lib/applications/qa/grounding";
import type { CareerFactWithSource } from "@/lib/career/fact-schema";
import {
  completeAiRun,
  createAiRun,
  listVerifiedFacts,
} from "@/lib/db/repositories/documents";
import {
  approveAnswer as approveRecord,
  createAnswerRecord,
  createEditedAnswerVersion,
  findAnswerByInputHash,
  findLibraryAnswer,
  getAnswer,
  listAnswers,
  listLibrary,
  type ApplicationAnswerRecord,
} from "@/lib/db/repositories/application-answers";
import { getJob } from "@/lib/db/repositories/jobs";
import { AppError } from "@/lib/errors";
import {
  approveAnswerSchema,
  updateAnswerSchema,
  type AnswerContent,
  type GenerateAnswerRequest,
  type QaSourceFact,
} from "@/lib/validation/application-qa";

function toSourceFact(fact: CareerFactWithSource): QaSourceFact {
  return {
    id: fact.id,
    category: fact.category,
    description: fact.description,
    evidence:
      typeof fact.attributes.evidence === "string" ? fact.attributes.evidence : null,
    sourceDocumentName: fact.sourceDocumentName,
    field: typeof fact.attributes.field === "string" ? fact.attributes.field : null,
  };
}

function toJobContext(job: Awaited<ReturnType<typeof getJob>>): AnswerJobContext {
  return {
    title: job.title,
    employer: job.employer,
    description: job.description,
    requiredSkills: job.requiredSkills,
    responsibilities: job.responsibilities,
  };
}

export async function generateAnswer(
  userId: string,
  jobId: string,
  request: GenerateAnswerRequest,
): Promise<ApplicationAnswerRecord> {
  const [job, verifiedFacts] = await Promise.all([
    getJob(userId, jobId),
    listVerifiedFacts(userId),
  ]);
  const question = request.question.text;
  const key = questionKey(question);
  const library = await findLibraryAnswer(userId, key);

  if (library && !request.force) {
    const inputHash = createHash("sha256")
      .update(`library|${library.answerId}|${job.id}`)
      .digest("hex");
    const previous = await findAnswerByInputHash({
      userId,
      jobId,
      questionKey: key,
      inputHash,
    });
    if (previous) return previous;

    const legalSignificance =
      library.category === "legal" || library.category === "work_authorization";
    const missingFacts = legalSignificance
      ? ["Explicit user confirmation is required for this question."]
      : [];
    const rationale = ["Reused from your approved answer library."];

    return createAnswerRecord({
      userId,
      jobId,
      questionText: question,
      questionKey: key,
      category: library.category,
      content: {
        text: library.answerText,
        evidenceFactIds: library.evidenceFactIds,
        missingFacts,
        rationale,
      },
      sourceFacts: library.sourceFacts,
      missingFacts,
      rationale,
      warnings: ["Reused from your approved answer library."],
      confidence: legalSignificance ? 0.45 : 1,
      needsUserInput: legalSignificance,
      legalSignificance,
      aiGenerationRunId: null,
      provider: null,
      model: null,
      promptVersion: APPLICATION_QA_PROMPT_VERSION,
      inputHash,
      origin: "library",
      status: legalSignificance ? "needs_user_input" : "approved",
      parentAnswerId: library.answerId,
    });
  }

  const sourceFacts = verifiedFacts.map(toSourceFact);
  const inputHash = createAnswerInputHash({
    questionKey: key,
    jobId: job.id,
    jobUpdatedAt: job.updatedAt.toISOString(),
    factIds: sourceFacts.map((fact) => fact.id),
    promptVersion: APPLICATION_QA_PROMPT_VERSION,
  });
  const previous = await findAnswerByInputHash({
    userId,
    jobId,
    questionKey: key,
    inputHash,
  });
  if (previous && !request.force) return previous;

  const provider = getAIProvider();
  const runId = await createAiRun({
    userId,
    flowName: "answerApplicationQuestions",
    provider: provider.providerId,
    model: getServerEnv().AI_MODEL_QA,
    promptVersion: APPLICATION_QA_PROMPT_VERSION,
    inputSummary: `${sourceFacts.length} verified facts for question ${key.slice(0, 12)}`,
  });

  try {
    const selection = await selectAnswerEvidence({
      question,
      job: toJobContext(job),
      facts: sourceFacts,
    });
    const selectedIds = new Set(selection.selection.selectedFactIds);
    const sources = sourceFacts.filter((fact) => selectedIds.has(fact.id));
    const conflicts = detectConflicts(sources);
    const legalSignificance =
      selection.selection.legalSignificance ||
      detectLegalSignificance(question, selection.selection.classification);
    const composed = composeAnswer({
      question,
      category: selection.selection.classification,
      job: toJobContext(job),
      sources,
      missingFacts: selection.selection.missingFacts,
      rationale: selection.selection.rationale,
      modelConfidence: selection.selection.confidence,
      needsUserInput: selection.selection.needsUserInput,
      legalSignificance,
      conflicts,
    });

    validateAnswerGrounding(composed.content, sourceFacts, { strict: true });

    const record = await createAnswerRecord({
      userId,
      jobId: job.id,
      questionText: question,
      questionKey: key,
      category: selection.selection.classification,
      content: composed.content,
      sourceFacts,
      missingFacts: composed.content.missingFacts,
      rationale: composed.content.rationale,
      warnings: [...selection.warnings, ...composed.warnings],
      confidence: composed.confidence,
      needsUserInput: composed.status === "needs_user_input",
      legalSignificance,
      aiGenerationRunId: runId,
      provider: selection.provider,
      model: selection.model,
      promptVersion: selection.promptVersion,
      inputHash: request.force ? `${inputHash}|force|${randomUUID()}` : inputHash,
    });
    await completeAiRun(userId, runId, "succeeded");
    return record;
  } catch (error) {
    const message =
      error instanceof AppError ? error.message : "Answer generation failed.";
    await completeAiRun(userId, runId, "failed", message);
    throw error;
  }
}

export async function editAnswer(
  userId: string,
  answerId: string,
  input: unknown,
): Promise<ApplicationAnswerRecord> {
  const { text } = updateAnswerSchema.parse(input);
  const parent = await getAnswer(userId, answerId);
  const content: AnswerContent = { ...parent.content, text };
  const validation = validateAnswerGrounding(content, parent.sourceFacts, {
    baseline: parent.content,
  });
  return createEditedAnswerVersion({
    userId,
    parent,
    content,
    warnings: validation.warnings,
    unverifiedEdits: validation.unverifiedEdits,
  });
}

export async function approveAnswer(
  userId: string,
  answerId: string,
  input: unknown,
): Promise<ApplicationAnswerRecord> {
  approveAnswerSchema.parse(input);
  return approveRecord(userId, answerId);
}

export async function getAnswerRecord(
  userId: string,
  answerId: string,
): Promise<ApplicationAnswerRecord> {
  return getAnswer(userId, answerId);
}

export async function listAnswerRecords(
  userId: string,
  jobId: string,
): Promise<ApplicationAnswerRecord[]> {
  await getJob(userId, jobId);
  return listAnswers(userId, jobId);
}

export async function listLibraryEntries(userId: string) {
  return listLibrary(userId);
}

export function suggestedCategory(question: string) {
  return classifyQuestion(question);
}
