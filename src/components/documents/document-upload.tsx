"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormMessage } from "@/components/auth/form-message";

type UploadResponse = {
  data?: { document?: { id: string; fileName: string } };
  error?: { message?: string };
};

export function DocumentUpload() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploaded, setUploaded] = useState<{ id: string; fileName: string } | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!file) {
      setError("Choose a PDF, DOCX, or TXT file first.");
      return;
    }
    setUploading(true);
    setError(null);
    setUploaded(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch("/api/documents", { method: "POST", body });
      const payload = (await response.json()) as UploadResponse;
      if (!response.ok || !payload.data?.document) {
        throw new Error(payload.error?.message ?? "Could not upload the document.");
      }
      setUploaded(payload.data.document);
      setFile(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload the document.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Upload a CV</CardTitle>
        <CardDescription>
          Originals are stored in a private, user-scoped Cloud Storage folder. Maximum 10
          MB.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="cv-file">CV file (PDF, DOCX, TXT)</Label>
            <Input
              id="cv-file"
              name="file"
              type="file"
              accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
            <p className="text-muted-foreground text-xs">
              Nothing is extracted automatically on upload. Review and approve every fact
              first.
            </p>
          </div>
          <Button type="submit" disabled={uploading}>
            {uploading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <UploadCloud className="h-4 w-4" />
            )}
            {uploading ? "Uploading…" : "Upload CV"}
          </Button>
        </form>
        {error ? (
          <div className="mt-4">
            <FormMessage type="error" message={error} />
          </div>
        ) : null}
        {uploaded ? (
          <div className="mt-4 space-y-2">
            <FormMessage type="success" message={`Uploaded ${uploaded.fileName}.`} />
            <Link
              className="text-primary text-sm font-medium underline underline-offset-4"
              href={`/documents/${uploaded.id}`}
            >
              Review and extract facts →
            </Link>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
