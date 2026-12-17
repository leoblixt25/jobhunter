"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

export function ClearProfileButton() {
  const router = useRouter();
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function clear() {
    const confirmed = window.confirm(
      "Delete all profile details, employment, education, skills, and languages? This cannot be undone.",
    );
    if (!confirmed) return;

    setClearing(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch("/api/profile", { method: "DELETE" });
      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok)
        throw new Error(payload.error?.message ?? "Could not delete profile data.");
      setSuccess("Profile data deleted. Refreshing…");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete profile data.");
    } finally {
      setClearing(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button variant="destructive" onClick={clear} disabled={clearing}>
          {clearing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Trash2 className="h-4 w-4" />
          )}
          Delete profile data
        </Button>
      </div>
      {error ? <FormMessage type="error" message={error} /> : null}
      {success ? <FormMessage type="success" message={success} /> : null}
    </div>
  );
}
