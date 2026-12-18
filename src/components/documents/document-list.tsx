import Link from "next/link";
import { FileText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/common/empty-state";
import type { DocumentSummary } from "@/lib/db/repositories/documents";

const statusVariant = {
  uploaded: "secondary",
  processing: "warning",
  ready: "success",
  failed: "destructive",
  deleted: "outline",
} as const;

export function DocumentList({ documents }: { documents: DocumentSummary[] }) {
  if (documents.length === 0) {
    return (
      <EmptyState
        icon={FileText}
        title="No CVs uploaded yet"
        description="Upload a PDF, DOCX, or TXT file to start building your career knowledge base."
      />
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Your CVs</CardTitle>
      </CardHeader>
      <CardContent className="divide-border divide-y">
        {documents.map((document) => (
          <div
            key={document.id}
            className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 space-y-1">
              <p className="truncate text-sm font-medium">{document.fileName}</p>
              <p className="text-muted-foreground text-xs">
                {document.mimeType.split("/").pop()?.toUpperCase()} ·{" "}
                {Math.max(1, Math.round(document.sizeBytes / 1024))} KB ·{" "}
                {document.createdAt.toLocaleDateString("en-GB")}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={statusVariant[document.status]}>{document.status}</Badge>
              {document.extractionStatus ? (
                <Badge variant="outline">{document.extractionStatus}</Badge>
              ) : null}
              <Badge variant="secondary">
                {document.verifiedFactCount}/{document.factCount} verified
              </Badge>
              <Link
                className="text-primary text-sm font-medium underline underline-offset-4"
                href={`/documents/${document.id}`}
              >
                Review
              </Link>
              <Link
                className="text-muted-foreground text-sm underline underline-offset-4"
                href={`/documents/${document.id}/preview`}
              >
                Preview
              </Link>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
