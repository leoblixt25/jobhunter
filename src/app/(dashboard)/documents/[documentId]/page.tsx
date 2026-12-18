import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { DeleteDocumentButton } from "@/components/documents/delete-document-button";
import { DownloadDocumentButton } from "@/components/documents/download-document-button";
import { ExtractionButton } from "@/components/documents/extraction-button";
import { FactReviewList } from "@/components/documents/fact-review-list";
import {
  getDocument,
  getLatestExtraction,
  listFactsForDocument,
} from "@/lib/db/repositories/documents";
import { currentUserId } from "@/lib/documents/service";
import { AppError } from "@/lib/errors";

export const metadata: Metadata = { title: "Review CV" };
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ documentId: string }> };

export default async function DocumentReviewPage({ params }: Props) {
  const { documentId } = await params;
  const userId = await currentUserId();

  let document;
  try {
    document = await getDocument(userId, documentId);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const [extraction, facts] = await Promise.all([
    getLatestExtraction(userId, documentId),
    listFactsForDocument(userId, documentId),
  ]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title={document.fileName}
        description="Review every extracted fact. Nothing changes your profile until you approve and apply it."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">
              {document.mimeType.split("/").pop()?.toUpperCase()}
            </Badge>
            <Link
              className="text-primary text-sm font-medium underline underline-offset-4"
              href={`/documents/${documentId}/preview`}
            >
              CV preview
            </Link>
          </div>
        }
      />

      <div className="flex flex-wrap gap-3">
        <DownloadDocumentButton documentId={documentId} />
        <DeleteDocumentButton documentId={documentId} />
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">Extraction</CardTitle>
          <ExtractionButton documentId={documentId} hasExtraction={Boolean(extraction)} />
        </CardHeader>
        <CardContent className="space-y-3">
          {!extraction ? (
            <EmptyState
              title="No extraction yet"
              description="Start AI extraction to create a reviewable list of career facts."
            />
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <Badge
                  variant={extraction.status === "failed" ? "destructive" : "secondary"}
                >
                  {extraction.status}
                </Badge>
                {extraction.model ? (
                  <Badge variant="outline">{extraction.model}</Badge>
                ) : null}
                <Badge variant="outline">{extraction.promptVersion}</Badge>
              </div>
              {extraction.errorMessage ? (
                <p className="text-destructive flex items-center gap-2 text-sm">
                  <AlertCircle className="h-4 w-4" aria-hidden="true" />
                  {extraction.errorMessage}
                </p>
              ) : null}
              {extraction.warnings.map((warning) => (
                <p key={warning} className="text-muted-foreground text-xs">
                  • {warning}
                </p>
              ))}
            </>
          )}
        </CardContent>
      </Card>

      {extraction && extraction.status !== "failed" ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Career facts</h2>
          <p className="text-muted-foreground text-sm">
            Facts are stored individually with category, source document, confidence, and
            review state.
          </p>
          <FactReviewList documentId={documentId} facts={facts} />
        </section>
      ) : null}
    </div>
  );
}
