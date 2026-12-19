"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Download, FileText, Loader2, Pencil, Save } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage } from "@/components/auth/form-message";
import type {
  DocumentArtifactType,
  DocumentLanguage,
  DocumentTemplateId,
  GeneratedContent,
  SourceFactSnapshot,
} from "@/lib/validation/document-generation";

export type GeneratedDocumentDto = {
  id: string;
  jobId: string;
  artifactType: DocumentArtifactType;
  language: DocumentLanguage;
  templateId: DocumentTemplateId;
  version: number;
  status: "draft" | "approved" | "archived";
  origin: "ai" | "user_edit";
  model: string | null;
  promptVersion: string;
  warnings: string[];
  unverifiedEdits: boolean;
  approvedAt: string | null;
  content: GeneratedContent;
  sourceFacts: SourceFactSnapshot[];
};

type ResponsePayload = {
  data?: { id?: string };
  error?: { message?: string };
};

export function GeneratedDocumentEditor({
  document,
}: {
  document: GeneratedDocumentDto;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<GeneratedContent>(
    () => JSON.parse(JSON.stringify(document.content)) as GeneratedContent,
  );
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function updateItem(sectionIndex: number, itemIndex: number, text: string) {
    setDraft((current) => ({
      ...current,
      sections: current.sections.map((section, sIndex) =>
        sIndex === sectionIndex
          ? {
              ...section,
              items: section.items.map((item, iIndex) =>
                iIndex === itemIndex ? { ...item, text } : item,
              ),
            }
          : section,
      ),
    }));
  }

  async function save() {
    setBusy("save");
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/document-generations/${document.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: draft }),
      });
      const payload = (await response.json()) as ResponsePayload;
      if (!response.ok || !payload.data?.id) {
        throw new Error(payload.error?.message ?? "Could not save the edited version.");
      }
      setNotice("A new edited version was saved and is awaiting approval.");
      setEditing(false);
      router.push(`/documents/generate/${payload.data.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the edited version.");
    } finally {
      setBusy(null);
    }
  }

  async function approve() {
    setBusy("approve");
    setError(null);
    try {
      const response = await fetch(`/api/document-generations/${document.id}/approve`, {
        method: "POST",
      });
      const payload = (await response.json()) as ResponsePayload;
      if (!response.ok) {
        throw new Error(payload.error?.message ?? "Could not approve the document.");
      }
      setNotice("Draft approved. It is now ready for downstream application use.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not approve the document.");
    } finally {
      setBusy(null);
    }
  }

  async function download(format: "pdf" | "docx") {
    setBusy(format);
    setError(null);
    try {
      const response = await fetch(
        `/api/document-generations/${document.id}/export?format=${format}`,
      );
      const payload = (await response.json()) as ResponsePayload & {
        data?: { url?: string; fileName?: string };
      };
      if (!response.ok || !payload.data?.url) {
        throw new Error(
          payload.error?.message ?? `Could not export ${format.toUpperCase()}.`,
        );
      }
      window.open(payload.data.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not export the document.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="text-base">{draft.title}</CardTitle>
            <p className="text-muted-foreground text-xs">{draft.subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">v{document.version}</Badge>
            <Badge variant={document.status === "approved" ? "success" : "warning"}>
              {document.status}
            </Badge>
            <Badge variant="outline">{document.origin}</Badge>
            {document.model ? <Badge variant="outline">{document.model}</Badge> : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? <FormMessage type="error" message={error} /> : null}
          {notice ? <FormMessage type="success" message={notice} /> : null}
          {document.warnings.map((warning, index) => (
            <p key={`${warning}-${index}`} className="text-muted-foreground text-xs">
              • {warning}
            </p>
          ))}
          {document.unverifiedEdits ? (
            <p className="text-destructive text-xs">
              This version contains user-edited text. Confirm it is accurate before
              approval.
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setEditing((current) => !current)}
            >
              {editing ? (
                <FileText className="h-3 w-3" />
              ) : (
                <Pencil className="h-3 w-3" />
              )}
              {editing ? "Preview" : "Edit"}
            </Button>
            {editing ? (
              <Button size="sm" onClick={() => void save()} disabled={busy === "save"}>
                {busy === "save" ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Save className="h-3 w-3" />
                )}
                Save as new version
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void approve()}
              disabled={busy === "approve" || document.status === "approved"}
            >
              {busy === "approve" ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Check className="h-3 w-3" />
              )}
              Approve draft
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void download("pdf")}
              disabled={busy !== null}
            >
              {busy === "pdf" ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Download className="h-3 w-3" />
              )}
              PDF
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void download("docx")}
              disabled={busy !== null}
            >
              {busy === "docx" ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Download className="h-3 w-3" />
              )}
              DOCX
            </Button>
          </div>
        </CardContent>
      </Card>

      {draft.sections.map((section, sectionIndex) => (
        <Card key={`${section.heading}-${sectionIndex}`}>
          <CardContent className="space-y-3 py-4">
            <h2 className="text-sm font-semibold">{section.heading}</h2>
            {section.items.map((item, itemIndex) => (
              <div key={`${item.text}-${itemIndex}`} className="space-y-2">
                {editing ? (
                  <Textarea
                    aria-label={`Edit ${section.heading} item ${itemIndex + 1}`}
                    value={item.text}
                    onChange={(event) =>
                      updateItem(sectionIndex, itemIndex, event.target.value)
                    }
                  />
                ) : (
                  <p className="text-sm leading-relaxed">- {item.text}</p>
                )}
                <div className="flex flex-wrap gap-1">
                  <Badge variant={item.kind === "claim" ? "secondary" : "outline"}>
                    {item.kind === "claim" ? "Verified fact" : "Template text"}
                  </Badge>
                  {item.factIds.map((id) => (
                    <Badge key={id} variant="outline" className="font-mono text-[10px]">
                      {id.slice(0, 8)}
                    </Badge>
                  ))}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ))}

      {draft.missingInformation.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Missing verified information</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="text-muted-foreground list-disc space-y-1 pl-5 text-sm">
              {draft.missingInformation.map((item, index) => (
                <li key={`${item}-${index}`}>{item}</li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Factual traceability</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-muted-foreground text-xs">
            Only these confirmed facts were available to the generation flow.
          </p>
          {document.sourceFacts.map((fact) => (
            <div key={fact.id} className="border-border border-l-2 pl-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="font-mono text-[10px]">
                  {fact.id.slice(0, 8)}
                </Badge>
                <Badge variant="secondary">{fact.category}</Badge>
              </div>
              <p className="mt-1 text-sm">{fact.description}</p>
              {fact.evidence ? (
                <p className="text-muted-foreground text-xs italic">“{fact.evidence}”</p>
              ) : null}
              <p className="text-muted-foreground text-xs">{fact.sourceDocumentName}</p>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
