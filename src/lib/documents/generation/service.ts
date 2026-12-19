import "server-only";

import { randomUUID } from "node:crypto";
import { getServerEnv } from "@/env";
import { getAIProvider } from "@/lib/ai";
import {
  DOCUMENT_GENERATION_PROMPT_VERSION,
  selectDocumentFacts,
} from "@/lib/ai/generate-document";
import type { CareerFactWithSource } from "@/lib/career/fact-schema";
import {
  completeAiRun,
  createAiRun,
  listVerifiedFacts,
} from "@/lib/db/repositories/documents";
import {
  approveGeneratedDocument as approveRecord,
  createEditedVersion,
  createGeneratedDocument,
  findGeneratedDocumentByInputHash,
  getGeneratedDocument,
  listDocumentVersions,
  listGeneratedDocuments,
  type GeneratedDocumentRecord,
} from "@/lib/db/repositories/generated-documents";
import { getJob } from "@/lib/db/repositories/jobs";
import { AppError } from "@/lib/errors";
import { buildDocumentContent } from "./templates";
import {
  createGenerationInputHash,
  validateGeneratedContent,
  type JobGroundingContext,
} from "./grounding";
import {
  generatedContentSchema,
  type DocumentArtifactType,
  type DocumentLanguage,
  type DocumentTemplateId,
  type GeneratedContent,
  type GenerateDocumentRequest,
  type SourceFactSnapshot,
} from "@/lib/validation/document-generation";

function toSourceFact(fact: CareerFactWithSource): SourceFactSnapshot {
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

function toJobContext(job: Awaited<ReturnType<typeof getJob>>): JobGroundingContext {
  return {
    title: job.title,
    employer: job.employer,
    description: job.description,
    requiredSkills: job.requiredSkills,
    preferredSkills: job.preferredSkills,
    responsibilities: job.responsibilities,
  };
}

export async function generateDocument(
  userId: string,
  request: GenerateDocumentRequest,
): Promise<GeneratedDocumentRecord> {
  const [job, verifiedFacts] = await Promise.all([
    getJob(userId, request.jobId),
    listVerifiedFacts(userId),
  ]);
  if (verifiedFacts.length === 0) {
    throw new AppError(
      "PRECONDITION_FAILED",
      "Approve at least one career fact before generating a document.",
    );
  }

  const sourceFacts = verifiedFacts.map(toSourceFact);
  const inputHash = createGenerationInputHash({
    jobId: job.id,
    jobUpdatedAt: job.updatedAt.toISOString(),
    artifactType: request.artifactType,
    language: request.language,
    templateId: request.templateId,
    factIds: sourceFacts.map((fact) => fact.id),
    promptVersion: DOCUMENT_GENERATION_PROMPT_VERSION,
  });

  const previous = await findGeneratedDocumentByInputHash({
    userId,
    jobId: job.id,
    artifactType: request.artifactType,
    language: request.language,
    templateId: request.templateId,
    inputHash,
  });
  if (previous && !request.force) return previous;

  const provider = getAIProvider();
  const runId = await createAiRun({
    userId,
    flowName: "generateDocument",
    provider: provider.providerId,
    model: getServerEnv().AI_MODEL_GENERATION,
    promptVersion: DOCUMENT_GENERATION_PROMPT_VERSION,
    inputSummary: `${sourceFacts.length} verified facts for ${job.title}`,
  });

  try {
    const selection = await selectDocumentFacts({
      job: toJobContext(job),
      facts: sourceFacts,
      artifactType: request.artifactType,
      language: request.language,
      templateId: request.templateId,
    });
    const selectedIds = new Set(selection.selection.selectedFactIds);
    const selectedFacts = sourceFacts.filter((fact) => selectedIds.has(fact.id));

    const content = buildDocumentContent({
      artifactType: request.artifactType,
      language: request.language,
      templateId: request.templateId,
      job: toJobContext(job),
      facts: selectedFacts,
      missingInformation: selection.selection.missingInformation,
    });
    const validation = validateGeneratedContent(content, sourceFacts, { strict: true });

    const document = await createGeneratedDocument({
      userId,
      jobId: job.id,
      artifactType: request.artifactType,
      language: request.language,
      templateId: request.templateId,
      content,
      sourceFacts,
      aiGenerationRunId: runId,
      provider: selection.provider,
      model: selection.model,
      promptVersion: selection.promptVersion,
      inputHash: request.force ? `${inputHash}|force|${randomUUID()}` : inputHash,
      warnings: [...selection.warnings, ...validation.warnings],
    });
    await completeAiRun(userId, runId, "succeeded");
    return document;
  } catch (error) {
    const message =
      error instanceof AppError ? error.message : "Document generation failed.";
    await completeAiRun(userId, runId, "failed", message);
    throw error;
  }
}

export async function editGeneratedDocument(
  userId: string,
  generationId: string,
  contentInput: unknown,
): Promise<GeneratedDocumentRecord> {
  const content = generatedContentSchema.parse(contentInput);
  const parent = await getGeneratedDocument(userId, generationId);
  const validation = validateGeneratedContent(content, parent.sourceFacts, {
    baseline: parent.content,
  });
  return createEditedVersion({
    userId,
    parent,
    content: content as GeneratedContent,
    warnings: validation.warnings,
    unverifiedEdits: validation.unverifiedEdits,
  });
}

export async function approveGeneratedDocument(
  userId: string,
  generationId: string,
): Promise<GeneratedDocumentRecord> {
  return approveRecord(userId, generationId);
}

export async function getGeneratedGeneration(
  userId: string,
  generationId: string,
): Promise<GeneratedDocumentRecord> {
  return getGeneratedDocument(userId, generationId);
}

export async function listGenerations(
  userId: string,
  filters: {
    jobId?: string;
    artifactType?: DocumentArtifactType;
    limit?: number;
    offset?: number;
  } = {},
) {
  return listGeneratedDocuments(userId, filters);
}

export async function listVersions(
  userId: string,
  input: {
    jobId: string;
    artifactType: DocumentArtifactType;
    language: DocumentLanguage;
    templateId: DocumentTemplateId;
  },
) {
  return listDocumentVersions(userId, input);
}
