"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Pencil, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { FormMessage } from "@/components/auth/form-message";
import { factCategoryLabels, type CareerFactWithSource } from "@/lib/career/fact-schema";

type ResponsePayload = { error?: { message?: string }; data?: unknown };

export function FactReviewList({
  documentId,
  facts,
}: {
  documentId: string;
  facts: CareerFactWithSource[];
}) {
  const router = useRouter();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const approvedCount = facts.filter(
    (fact) =>
      fact.verificationStatus === "verified" && fact.confirmationStatus === "confirmed",
  ).length;

  async function patchFact(factId: string, body: Record<string, unknown>) {
    setBusyId(factId);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(`/api/facts/${factId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json()) as ResponsePayload;
      if (!response.ok)
        throw new Error(payload.error?.message ?? "Could not update the fact.");
      setEditingId(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the fact.");
    } finally {
      setBusyId(null);
    }
  }

  async function removeFact(factId: string) {
    setBusyId(factId);
    setError(null);
    try {
      const response = await fetch(`/api/facts/${factId}`, { method: "DELETE" });
      const payload = (await response.json()) as ResponsePayload;
      if (!response.ok)
        throw new Error(payload.error?.message ?? "Could not remove the fact.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove the fact.");
    } finally {
      setBusyId(null);
    }
  }

  async function applyApproved() {
    setApplying(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(`/api/documents/${documentId}/apply`, {
        method: "POST",
      });
      const payload = (await response.json()) as ResponsePayload & {
        data?: { appliedFactCount?: number };
      };
      if (!response.ok)
        throw new Error(payload.error?.message ?? "Could not apply facts.");
      setMessage(
        `${payload.data?.appliedFactCount ?? approvedCount} approved fact(s) applied to your profile.`,
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not apply facts.");
    } finally {
      setApplying(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground text-sm">
          {facts.length} extracted fact(s) · {approvedCount} approved
        </p>
        <Button onClick={applyApproved} disabled={applying || approvedCount === 0}>
          {applying ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Check className="h-4 w-4" />
          )}
          Apply approved facts to profile
        </Button>
      </div>
      {error ? <FormMessage type="error" message={error} /> : null}
      {message ? <FormMessage type="success" message={message} /> : null}

      {facts.map((fact) => {
        const busy = busyId === fact.id;
        const editing = editingId === fact.id;
        const evidence =
          typeof fact.attributes.evidence === "string" ? fact.attributes.evidence : null;
        return (
          <Card key={fact.id}>
            <CardContent className="space-y-3 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{factCategoryLabels[fact.category]}</Badge>
                <Badge variant="secondary">
                  Confidence {Math.round(fact.extractionConfidence * 100)}%
                </Badge>
                <Badge
                  variant={
                    fact.verificationStatus === "verified"
                      ? "success"
                      : fact.verificationStatus === "rejected"
                        ? "destructive"
                        : "warning"
                  }
                >
                  {fact.verificationStatus}
                </Badge>
                <Badge variant="outline">user: {fact.confirmationStatus}</Badge>
              </div>

              {editing ? (
                <Input
                  aria-label={`Edit fact ${fact.id}`}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                />
              ) : (
                <p className="text-sm leading-relaxed">{fact.description}</p>
              )}
              {evidence ? (
                <p className="text-muted-foreground border-muted border-l-2 pl-3 text-xs italic">
                  Source quote: “{evidence}”
                </p>
              ) : null}
              <p className="text-muted-foreground text-xs">
                From {fact.sourceDocumentName}
              </p>

              <div className="flex flex-wrap gap-2">
                {editing ? (
                  <>
                    <Button
                      size="sm"
                      disabled={busy || !draft.trim()}
                      onClick={() => void patchFact(fact.id, { description: draft })}
                    >
                      Save edit
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        setEditingId(fact.id);
                        setDraft(fact.description);
                      }}
                    >
                      <Pencil className="h-3 w-3" /> Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy || fact.verificationStatus === "verified"}
                      onClick={() => void patchFact(fact.id, { decision: "confirm" })}
                    >
                      <Check className="h-3 w-3" /> Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy || fact.verificationStatus === "rejected"}
                      onClick={() => void patchFact(fact.id, { decision: "reject" })}
                    >
                      <X className="h-3 w-3" /> Reject
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => void removeFact(fact.id)}
                    >
                      <Trash2 className="h-3 w-3" /> Remove
                    </Button>
                  </>
                )}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
