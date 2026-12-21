import "server-only";

import { createHash } from "node:crypto";
import type { GeneratedContent } from "@/lib/validation/document-generation";
import type { ArtifactType, PrepareApplicationInput } from "@/lib/validation/submission";
import { AppError } from "@/lib/errors";
import {
  createArtifactVersion,
  getOrCreateApplication,
  updateApplicationStatus,
  type ApplicationArtifactRecord,
  type ApplicationRecord,
} from "@/lib/db/repositories/submissions";
import { listGeneratedDocuments } from "@/lib/db/repositories/generated-documents";
import { listAnswers } from "@/lib/db/repositories/application-answers";
import { getJob } from "@/lib/db/repositories/jobs";
import type {
  LegalAttestation,
  PackageArtifact,
  PackageSnapshot,
} from "@/lib/submissions/types";

function sha256(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function renderGeneratedContent(content: GeneratedContent): string {
  const parts = [content.title];
  if (content.subtitle) parts.push(content.subtitle);
  for (const section of content.sections) {
    parts.push(section.heading);
    for (const item of section.items) parts.push(item.text);
  }
  return parts.join("\n").slice(0, 20_000);
}

function documentArtifactType(type: string): ArtifactType {
  if (type === "cv" || type === "cover_letter") return type;
  return "supporting_document";
}

export function validatePackageSnapshot(snapshot: PackageSnapshot): {
  ok: boolean;
  errors: string[];
  warnings: string[];
} {
  const errors = [...snapshot.blockers];
  if (!isHttpsUrl(snapshot.destinationUrl)) {
    errors.push("A valid HTTPS application destination is required.");
  }
  if (!snapshot.artifacts.some((artifact) => artifact.artifactType === "cv")) {
    errors.push("An approved tailored CV is required.");
  }
  if (snapshot.artifacts.length === 0) {
    errors.push("At least one approved artifact is required.");
  }
  return {
    ok: errors.length === 0,
    errors: [...new Set(errors)],
    warnings: [...new Set(snapshot.warnings)],
  };
}

export async function buildPackageSnapshot(
  userId: string,
  application: ApplicationRecord,
): Promise<PackageSnapshot> {
  const [job, generated, answers] = await Promise.all([
    getJob(userId, application.jobId),
    listGeneratedDocuments(userId, { jobId: application.jobId, limit: 100 }),
    listAnswers(userId, application.jobId),
  ]);

  const artifacts: PackageArtifact[] = [];
  const missingInformation: string[] = [];
  const blockers: string[] = [];
  const warnings: string[] = [];
  const legalAttestations: LegalAttestation[] = [];

  for (const document of generated.items.filter((item) => item.status === "approved")) {
    const artifactType = documentArtifactType(document.artifactType);
    artifacts.push({
      artifactType,
      sourceId: document.id,
      version: document.version,
      contentHash: sha256({
        id: document.id,
        version: document.version,
        content: document.content,
        sourceFactIds: document.sourceFactIds,
      }),
      title: document.content.title,
      bodyText: renderGeneratedContent(document.content),
      metadata: {
        language: document.language,
        templateId: document.templateId,
        origin: document.origin,
      },
    });
    missingInformation.push(...document.content.missingInformation);
    if (document.unverifiedEdits) {
      blockers.push(
        `${document.content.title} contains unverified edits and must be re-reviewed.`,
      );
    }
  }

  for (const answer of answers.filter((item) => item.status === "approved")) {
    artifacts.push({
      artifactType: "answer",
      sourceId: answer.id,
      version: answer.version,
      contentHash: sha256({
        id: answer.id,
        version: answer.version,
        text: answer.content.text,
        evidenceFactIds: answer.content.evidenceFactIds,
      }),
      title: answer.questionText,
      bodyText: `Question: ${answer.questionText}\nAnswer: ${answer.content.text}`,
      metadata: {
        category: answer.category,
        origin: answer.origin,
        legalSignificance: answer.legalSignificance,
      },
    });
    missingInformation.push(...answer.content.missingFacts);
    if (answer.needsUserInput) {
      blockers.push(`Answer for "${answer.questionText}" needs user input.`);
    }
    if (answer.legalSignificance) {
      legalAttestations.push({
        answerId: answer.id,
        questionText: answer.questionText,
        answerText: answer.content.text,
      });
    }
  }

  for (const answer of answers.filter(
    (item) => item.status === "draft" || item.status === "needs_user_input",
  )) {
    blockers.push(`Answer for "${answer.questionText}" is not approved.`);
  }

  const hashBasis = {
    jobId: job.id,
    applicationUrl: job.applicationUrl,
    artifacts: artifacts
      .map((artifact) => ({
        artifactType: artifact.artifactType,
        sourceId: artifact.sourceId,
        version: artifact.version,
        contentHash: artifact.contentHash,
      }))
      .sort((a, b) =>
        `${a.artifactType}|${a.sourceId}|${a.version}`.localeCompare(
          `${b.artifactType}|${b.sourceId}|${b.version}`,
        ),
      ),
  };

  return {
    jobId: job.id,
    jobTitle: job.title,
    employer: job.employer,
    destinationUrl: job.applicationUrl,
    artifacts,
    legalAttestations,
    missingInformation: [...new Set(missingInformation)],
    blockers: [...new Set(blockers)],
    warnings: [...new Set(warnings)],
    packageHash: sha256(hashBasis),
  };
}

export async function prepareApplicationPackage(
  userId: string,
  input: PrepareApplicationInput,
): Promise<{
  application: ApplicationRecord;
  snapshot: PackageSnapshot;
  artifacts: ApplicationArtifactRecord[];
}> {
  const application = await getOrCreateApplication({
    userId,
    jobId: input.jobId,
    baseDocumentId: input.baseDocumentId,
    notes: input.notes,
  });

  if (
    ["submitted", "interview", "offer", "rejected", "withdrawn", "closed"].includes(
      application.status,
    )
  ) {
    throw new AppError("CONFLICT", "This application is already closed for editing.");
  }
  if (application.status === "submission_pending") {
    throw new AppError("CONFLICT", "A submission is currently in progress.");
  }

  const snapshot = await buildPackageSnapshot(userId, application);
  const storedArtifacts: ApplicationArtifactRecord[] = [];
  for (const artifact of snapshot.artifacts) {
    storedArtifacts.push(
      await createArtifactVersion({
        userId,
        applicationId: application.id,
        artifactType: artifact.artifactType as ArtifactType,
        sourceId: artifact.sourceId,
        version: artifact.version,
        contentHash: artifact.contentHash,
        metadata: artifact.metadata,
      }),
    );
  }
  storedArtifacts.push(
    await createArtifactVersion({
      userId,
      applicationId: application.id,
      artifactType: "package",
      sourceId: application.id,
      version: 1,
      contentHash: snapshot.packageHash,
      metadata: { artifactCount: snapshot.artifacts.length },
    }),
  );

  let finalApplication = application;
  if (application.approvedPackageHash !== snapshot.packageHash) {
    if (application.status === "approved") {
      finalApplication = await updateApplicationStatus({
        userId,
        applicationId: application.id,
        from: "approved",
        to: "ready_for_review",
        approvedPackageHash: null,
        auditEvent: "application.generated",
        auditPayload: { packageHash: snapshot.packageHash, reason: "package_changed" },
      });
    } else if (
      application.status === "draft" ||
      application.status === "needs_user_action" ||
      application.status === "submission_failed"
    ) {
      finalApplication = await updateApplicationStatus({
        userId,
        applicationId: application.id,
        from: application.status,
        to: "ready_for_review",
        approvedPackageHash: null,
        auditEvent: "application.generated",
        auditPayload: { packageHash: snapshot.packageHash },
      });
    } else if (application.status === "ready_for_review") {
      // Package changed but state is already review; clear stale approval hash.
      finalApplication = await (async () => {
        const { query } = await import("@/lib/db/client");
        const { rows } = await query<Record<string, unknown>>(
          `UPDATE applications
           SET approved_package_hash = NULL, updated_at = now()
           WHERE id = $1 AND user_id = $2 AND status = 'ready_for_review'
           RETURNING *`,
          [application.id, userId],
        );
        return rows[0]
          ? {
              ...application,
              approvedPackageHash: null,
              updatedAt: new Date(String(rows[0].updated_at)),
            }
          : application;
      })();
    }
  }

  return { application: finalApplication, snapshot, artifacts: storedArtifacts };
}
