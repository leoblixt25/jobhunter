import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/common/page-header";
import { CompletionCard } from "@/components/profile/completion-card";
import { CvPreview } from "@/components/documents/cv-preview";
import { DownloadDocumentButton } from "@/components/documents/download-document-button";
import { PrintButton } from "@/components/documents/print-button";
import { cvExtractionSchema } from "@/lib/ai/cv-extraction-schema";
import {
  getDocument,
  getLatestExtraction,
  listFactsForDocument,
} from "@/lib/db/repositories/documents";
import {
  ensureProfileRecords,
  getPreferences,
  getProfile,
} from "@/lib/db/repositories/profile";
import { currentUserId } from "@/lib/documents/service";
import { AppError } from "@/lib/errors";
import { calculateProfileCompletion } from "@/lib/profile-completion";
import { profileSchema } from "@/lib/validation/profile";

export const metadata: Metadata = { title: "CV preview" };
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ documentId: string }> };

export default async function DocumentPreviewPage({ params }: Props) {
  const { documentId } = await params;
  const userId = await currentUserId();

  let document;
  try {
    document = await getDocument(userId, documentId);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") notFound();
    throw error;
  }

  await ensureProfileRecords(userId);
  const [extraction, facts, profileRecord, preferences] = await Promise.all([
    getLatestExtraction(userId, documentId),
    listFactsForDocument(userId, documentId),
    getProfile(userId),
    getPreferences(userId),
  ]);
  const profile = profileSchema.parse(profileRecord);
  const completion = calculateProfileCompletion(profile, preferences);
  const parsedExtraction = cvExtractionSchema.safeParse(extraction?.extractedData);
  const missingInformation = parsedExtraction.success
    ? parsedExtraction.data.missingInformation
    : [];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="CV preview"
        description={`Read-only preview based on your approved profile facts and ${document.fileName}.`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <PrintButton />
            <DownloadDocumentButton documentId={documentId} />
          </div>
        }
      />

      <Link
        className="text-primary flex items-center gap-1 text-sm font-medium underline underline-offset-4"
        href={`/documents/${documentId}`}
      >
        <ArrowLeft className="h-3 w-3" /> Back to review
      </Link>

      <CompletionCard score={completion.score} missing={completion.missing} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">How this preview is built</CardTitle>
        </CardHeader>
        <CardContent className="text-muted-foreground text-sm">
          The profile section shows your saved profile. The fact section shows only facts
          you approved during review. Unverified or rejected facts and anything the source
          CV did not contain are never shown as qualifications.
        </CardContent>
      </Card>

      <CvPreview
        facts={facts}
        profile={profile}
        missingInformation={missingInformation}
      />
    </div>
  );
}
