"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

type ExtractionResponse = { error?: { message?: string } };

export function ExtractionButton({
  documentId,
  hasExtraction,
}: {
  documentId: string;
  hasExtraction: boolean;
}) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setRunning(true);
    setError(null);
    try {
      const response = await fetch(`/api/documents/${documentId}/extract`, {
        method: "POST",
      });
      const payload = (await response.json()) as ExtractionResponse;
      if (!response.ok) throw new Error(payload.error?.message ?? "Extraction failed.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Extraction failed.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-2">
      <Button onClick={run} disabled={running}>
        {running ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Sparkles className="h-4 w-4" />
        )}
        {running ? "Extracting…" : hasExtraction ? "Re-extract CV" : "Extract facts"}
      </Button>
      <p className="text-muted-foreground text-xs">
        Extraction is AI-assisted. Every fact stays unverified until you approve it.
      </p>
      {error ? <FormMessage type="error" message={error} /> : null}
    </div>
  );
}
