"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormMessage } from "@/components/auth/form-message";
import {
  documentArtifactLabels,
  documentArtifactTypes,
  documentLanguageLabels,
  documentLanguages,
  documentTemplateLabels,
  documentTemplates,
  type DocumentArtifactType,
  type DocumentLanguage,
  type DocumentTemplateId,
} from "@/lib/validation/document-generation";

type JobOption = { id: string; title: string; employer: string };

type ResponsePayload = {
  data?: { id?: string };
  error?: { message?: string };
};

export function GenerationForm({
  jobs,
  initialJobId,
}: {
  jobs: JobOption[];
  initialJobId?: string;
}) {
  const router = useRouter();
  const [jobId, setJobId] = useState(initialJobId ?? jobs[0]?.id ?? "");
  const [artifactType, setArtifactType] = useState<DocumentArtifactType>("cv");
  const [language, setLanguage] = useState<DocumentLanguage>("en");
  const [templateId, setTemplateId] = useState<DocumentTemplateId>("standard");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function generate() {
    if (!jobId) {
      setError("Save a job before generating a document.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/document-generations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId, artifactType, language, templateId }),
      });
      const payload = (await response.json()) as ResponsePayload;
      if (!response.ok || !payload.data?.id) {
        throw new Error(payload.error?.message ?? "Could not generate the document.");
      }
      router.push(`/documents/generate/${payload.data.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate the document.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Create a tailored document</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="generation-job">Job</Label>
            <Select value={jobId} onValueChange={setJobId}>
              <SelectTrigger id="generation-job">
                <SelectValue placeholder="Choose a saved job" />
              </SelectTrigger>
              <SelectContent>
                {jobs.map((job) => (
                  <SelectItem key={job.id} value={job.id}>
                    {job.title} · {job.employer}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="generation-artifact">Document type</Label>
            <Select
              value={artifactType}
              onValueChange={(value) => setArtifactType(value as DocumentArtifactType)}
            >
              <SelectTrigger id="generation-artifact">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {documentArtifactTypes.map((type) => (
                  <SelectItem key={type} value={type}>
                    {documentArtifactLabels[type]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="generation-language">Language</Label>
            <Select
              value={language}
              onValueChange={(value) => setLanguage(value as DocumentLanguage)}
            >
              <SelectTrigger id="generation-language">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {documentLanguages.map((item) => (
                  <SelectItem key={item} value={item}>
                    {documentLanguageLabels[item]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="generation-template">Template</Label>
            <Select
              value={templateId}
              onValueChange={(value) => setTemplateId(value as DocumentTemplateId)}
            >
              <SelectTrigger id="generation-template">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {documentTemplates.map((item) => (
                  <SelectItem key={item} value={item}>
                    {documentTemplateLabels[item]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {error ? <FormMessage type="error" message={error} /> : null}
        <p className="text-muted-foreground text-xs">
          The model selects verified facts; wording is assembled from those facts only.
          Every draft requires your review before approval.
        </p>
        <Button onClick={() => void generate()} disabled={busy || !jobId}>
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          Generate draft
        </Button>
      </CardContent>
    </Card>
  );
}
