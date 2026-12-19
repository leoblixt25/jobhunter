import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import {
  GeneratedDocumentEditor,
  type GeneratedDocumentDto,
} from "@/components/documents/generated-document-editor";
import {
  GenerationList,
  type GenerationListItem,
} from "@/components/documents/generation-list";
import { currentUserId } from "@/lib/documents/service";
import { getGeneratedGeneration, listVersions } from "@/lib/documents/generation/service";
import { AppError } from "@/lib/errors";

export const metadata: Metadata = { title: "Review generated document" };
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ generationId: string }> };

export default async function GeneratedDocumentPage({ params }: Props) {
  const { generationId } = await params;
  const userId = await currentUserId();

  let generation;
  try {
    generation = await getGeneratedGeneration(userId, generationId);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") notFound();
    throw error;
  }

  const versions = await listVersions(userId, {
    jobId: generation.jobId,
    artifactType: generation.artifactType,
    language: generation.language,
    templateId: generation.templateId,
  });

  const dto: GeneratedDocumentDto = {
    id: generation.id,
    jobId: generation.jobId,
    artifactType: generation.artifactType,
    language: generation.language,
    templateId: generation.templateId,
    version: generation.version,
    status: generation.status,
    origin: generation.origin,
    model: generation.model,
    promptVersion: generation.promptVersion,
    warnings: generation.warnings,
    unverifiedEdits: generation.unverifiedEdits,
    approvedAt: generation.approvedAt?.toISOString() ?? null,
    content: generation.content,
    sourceFacts: generation.sourceFacts,
  };

  const versionItems: GenerationListItem[] = versions.map((item) => ({
    id: item.id,
    jobTitle: item.jobTitle,
    jobEmployer: item.jobEmployer,
    artifactType: item.artifactType,
    language: item.language,
    templateId: item.templateId,
    version: item.version,
    status: item.status,
    origin: item.origin,
    model: item.model,
    sourceFactCount: item.sourceFactIds.length,
    createdAt: item.createdAt.toISOString(),
  }));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title={`Document version ${generation.version}`}
        description="Review each statement, approve only accurate content, and export a traceable PDF or DOCX."
        action={
          <Link
            className="text-primary text-sm font-medium underline underline-offset-4"
            href="/documents/generate"
          >
            New document
          </Link>
        }
      />
      <GeneratedDocumentEditor document={dto} />
      <GenerationList items={versionItems} title="Version history" />
    </div>
  );
}
