import Link from "next/link";
import { FileText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/common/empty-state";
import {
  documentArtifactLabels,
  documentLanguageLabels,
  documentTemplateLabels,
  type DocumentArtifactType,
  type DocumentLanguage,
  type DocumentTemplateId,
} from "@/lib/validation/document-generation";

export type GenerationListItem = {
  id: string;
  jobTitle: string;
  jobEmployer: string;
  artifactType: DocumentArtifactType;
  language: DocumentLanguage;
  templateId: DocumentTemplateId;
  version: number;
  status: "draft" | "approved" | "archived";
  origin: "ai" | "user_edit";
  model: string | null;
  sourceFactCount: number;
  createdAt: string;
};

const statusVariant = {
  draft: "warning",
  approved: "success",
  archived: "outline",
} as const;

export function GenerationList({
  items,
  title = "Generated documents",
}: {
  items: GenerationListItem[];
  title?: string;
}) {
  if (items.length === 0) {
    return (
      <EmptyState
        icon={FileText}
        title="No drafts yet"
        description="Generate a document from verified career facts to see its versions here."
      />
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="divide-border divide-y">
        {items.map((item) => (
          <div
            key={item.id}
            className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 space-y-1">
              <p className="truncate text-sm font-medium">
                {documentArtifactLabels[item.artifactType]} · v{item.version}
              </p>
              <p className="text-muted-foreground truncate text-xs">
                {item.jobTitle} · {item.jobEmployer}
              </p>
              <p className="text-muted-foreground text-xs">
                {documentLanguageLabels[item.language]} ·{" "}
                {documentTemplateLabels[item.templateId]} · {item.sourceFactCount}{" "}
                verified facts · {new Date(item.createdAt).toLocaleString("en-GB")}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={statusVariant[item.status]}>{item.status}</Badge>
              <Badge variant="outline">{item.origin}</Badge>
              {item.model ? <Badge variant="outline">{item.model}</Badge> : null}
              <Link
                className="text-primary text-sm font-medium underline underline-offset-4"
                href={`/documents/generate/${item.id}`}
              >
                Review
              </Link>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
