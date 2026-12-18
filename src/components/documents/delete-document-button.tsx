"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

export function DeleteDocumentButton({ documentId }: { documentId: string }) {
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    if (!window.confirm("Delete this CV, its extraction, and its career facts?")) return;
    setDeleting(true);
    setError(null);
    try {
      const response = await fetch(`/api/documents/${documentId}`, { method: "DELETE" });
      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok)
        throw new Error(payload.error?.message ?? "Could not delete the CV.");
      router.push("/documents");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the CV.");
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-2">
      <Button variant="destructive" size="sm" onClick={remove} disabled={deleting}>
        {deleting ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Trash2 className="h-4 w-4" />
        )}
        Delete CV
      </Button>
      {error ? <FormMessage type="error" message={error} /> : null}
    </div>
  );
}
