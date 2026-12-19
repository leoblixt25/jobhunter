"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Pencil, Save, ShieldAlert, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage } from "@/components/auth/form-message";
import {
  questionCategoryLabels,
  type AnswerContent,
  type QaSourceFact,
  type QuestionCategory,
} from "@/lib/validation/application-qa";

export type AnswerDto = {
  id: string;
  questionText: string;
  category: QuestionCategory;
  status: "draft" | "needs_user_input" | "approved" | "archived";
  origin: "ai" | "user_edit" | "library";
  version: number;
  content: AnswerContent;
  confidence: number;
  needsUserInput: boolean;
  legalSignificance: boolean;
  warnings: string[];
  sourceFacts: QaSourceFact[];
  createdAt: string;
};

export type LibraryDto = {
  id: string;
  questionText: string;
  answerText: string;
  category: QuestionCategory;
  useCount: number;
};

type ResponsePayload = {
  data?: AnswerDto;
  error?: { message?: string };
};

const statusVariant = {
  draft: "warning",
  needs_user_input: "destructive",
  approved: "success",
  archived: "outline",
} as const;

export function QuestionWorkspace({
  jobId,
  initialAnswers,
  library,
}: {
  jobId: string;
  initialAnswers: AnswerDto[];
  library: LibraryDto[];
}) {
  const router = useRouter();
  const [question, setQuestion] = useState("");
  const [force, setForce] = useState(false);
  const [answers, setAnswers] = useState(initialAnswers);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");
  const [confirmedId, setConfirmedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function upsert(answer: AnswerDto) {
    setAnswers((current) => [answer, ...current.filter((item) => item.id !== answer.id)]);
  }

  async function generate() {
    setBusy("generate");
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/applications/${jobId}/answers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, force }),
      });
      const payload = (await response.json()) as ResponsePayload;
      if (!response.ok || !payload.data) {
        throw new Error(payload.error?.message ?? "Could not generate the answer.");
      }
      upsert(payload.data);
      setQuestion("");
      setForce(false);
      setNotice(
        payload.data.origin === "library"
          ? "Reused an approved answer from your library."
          : "Draft answer created. Review the evidence before approval.",
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate the answer.");
    } finally {
      setBusy(null);
    }
  }

  async function save(answer: AnswerDto) {
    setBusy(`save-${answer.id}`);
    setError(null);
    try {
      const response = await fetch(`/api/applications/answers/${answer.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: draftText }),
      });
      const payload = (await response.json()) as ResponsePayload;
      if (!response.ok || !payload.data) {
        throw new Error(payload.error?.message ?? "Could not save the edited answer.");
      }
      upsert(payload.data);
      setEditingId(null);
      setNotice("A new edited version was saved and needs review.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the edited answer.");
    } finally {
      setBusy(null);
    }
  }

  async function approve(answer: AnswerDto) {
    if (confirmedId !== answer.id) {
      setError("Confirm that the answer is accurate before approving it.");
      return;
    }
    setBusy(`approve-${answer.id}`);
    setError(null);
    try {
      const response = await fetch(`/api/applications/answers/${answer.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      const payload = (await response.json()) as ResponsePayload;
      if (!response.ok || !payload.data) {
        throw new Error(payload.error?.message ?? "Could not approve the answer.");
      }
      upsert(payload.data);
      setConfirmedId(null);
      setNotice("Answer approved and saved to your reusable answer library.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not approve the answer.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ask an application question</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="application-question">Question</Label>
            <Textarea
              id="application-question"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="How many years of experience do you have with Node.js?"
              rows={3}
            />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <Checkbox
                id="force-answer"
                checked={force}
                onCheckedChange={(value) => setForce(value === true)}
              />
              <Label htmlFor="force-answer" className="text-sm font-normal">
                Generate a fresh answer instead of reusing the library
              </Label>
            </div>
            <Button
              onClick={() => void generate()}
              disabled={busy !== null || question.trim().length < 3}
            >
              {busy === "generate" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              Generate answer
            </Button>
          </div>
          <p className="text-muted-foreground text-xs">
            Answers are assembled only from facts you approved in your career knowledge
            base. Sensitive or unsupported questions are flagged for your confirmation.
          </p>
          {error ? <FormMessage type="error" message={error} /> : null}
          {notice ? <FormMessage type="success" message={notice} /> : null}
        </CardContent>
      </Card>

      {library.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Approved answer library</CardTitle>
          </CardHeader>
          <CardContent className="divide-border divide-y">
            {library.map((entry) => (
              <div key={entry.id} className="space-y-1 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">
                    {questionCategoryLabels[entry.category]}
                  </Badge>
                  <Badge variant="secondary">used {entry.useCount}×</Badge>
                </div>
                <p className="text-sm font-medium">{entry.questionText}</p>
                <p className="text-muted-foreground text-sm">{entry.answerText}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {answers.length === 0 ? (
        <Card>
          <CardContent className="text-muted-foreground py-8 text-center text-sm">
            No answers yet for this job.
          </CardContent>
        </Card>
      ) : null}

      {answers.map((answer) => (
        <Card key={answer.id}>
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <CardTitle className="text-base">{answer.questionText}</CardTitle>
              <p className="text-muted-foreground text-xs">
                {questionCategoryLabels[answer.category]} · v{answer.version} ·{" "}
                {new Date(answer.createdAt).toLocaleString("en-GB")}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={statusVariant[answer.status]}>{answer.status}</Badge>
              <Badge variant="outline">{answer.origin}</Badge>
              <Badge variant="outline">
                {Math.round(answer.confidence * 100)}% confidence
              </Badge>
              {answer.legalSignificance ? (
                <Badge variant="destructive">
                  <ShieldAlert className="mr-1 h-3 w-3" />
                  confirmation required
                </Badge>
              ) : null}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {editingId === answer.id ? (
              <Textarea
                aria-label={`Edit answer for ${answer.questionText}`}
                value={draftText}
                onChange={(event) => setDraftText(event.target.value)}
                rows={4}
              />
            ) : (
              <p className="rounded-md border p-3 text-sm leading-relaxed">
                {answer.content.text}
              </p>
            )}

            {answer.content.missingFacts.length > 0 ? (
              <div className="space-y-1">
                <p className="text-sm font-medium">Missing verified information</p>
                <ul className="text-muted-foreground list-disc space-y-1 pl-5 text-sm">
                  {answer.content.missingFacts.map((item, index) => (
                    <li key={`${item}-${index}`}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {answer.warnings.length > 0 ? (
              <ul className="text-muted-foreground list-disc space-y-1 pl-5 text-xs">
                {answer.warnings.map((warning, index) => (
                  <li key={`${warning}-${index}`}>{warning}</li>
                ))}
              </ul>
            ) : null}

            {answer.sourceFacts.length > 0 ? (
              <details className="border-border rounded-md border p-3">
                <summary className="cursor-pointer text-sm font-medium">
                  Verified evidence ({answer.sourceFacts.length})
                </summary>
                <div className="mt-3 space-y-2">
                  {answer.sourceFacts.map((fact) => (
                    <div key={fact.id} className="border-border border-l-2 pl-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="secondary">{fact.category}</Badge>
                        {fact.field ? (
                          <Badge variant="outline">{fact.field}</Badge>
                        ) : null}
                      </div>
                      <p className="mt-1 text-sm">{fact.description}</p>
                      {fact.evidence ? (
                        <p className="text-muted-foreground text-xs italic">
                          “{fact.evidence}”
                        </p>
                      ) : null}
                      <p className="text-muted-foreground text-xs">
                        {fact.sourceDocumentName}
                      </p>
                    </div>
                  ))}
                </div>
              </details>
            ) : null}

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-2">
                {editingId === answer.id ? (
                  <>
                    <Button
                      size="sm"
                      onClick={() => void save(answer)}
                      disabled={busy !== null}
                    >
                      {busy === `save-${answer.id}` ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Save className="h-3 w-3" />
                      )}
                      Save version
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditingId(answer.id);
                      setDraftText(answer.content.text);
                    }}
                    disabled={answer.status === "approved"}
                  >
                    <Pencil className="h-3 w-3" />
                    Edit
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void approve(answer)}
                  disabled={
                    busy !== null ||
                    answer.status === "approved" ||
                    confirmedId !== answer.id
                  }
                >
                  {busy === `approve-${answer.id}` ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Check className="h-3 w-3" />
                  )}
                  Approve
                </Button>
              </div>
              {answer.status !== "approved" ? (
                <div className="flex items-center gap-2">
                  <Checkbox
                    id={`confirm-${answer.id}`}
                    checked={confirmedId === answer.id}
                    onCheckedChange={(value) =>
                      setConfirmedId(value === true ? answer.id : null)
                    }
                  />
                  <Label htmlFor={`confirm-${answer.id}`} className="text-xs font-normal">
                    I confirm this answer is accurate
                  </Label>
                </div>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
