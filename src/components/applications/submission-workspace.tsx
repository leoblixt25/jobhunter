"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Send,
  ShieldAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormMessage } from "@/components/auth/form-message";
import type { ApplicationDetail } from "@/lib/submissions/service";

type Props = {
  jobId: string;
  initial: ApplicationDetail;
  approvedAnswers: Array<{
    id: string;
    questionText: string;
    legalSignificance: boolean;
  }>;
};

type ApiError = { error?: { message?: string } };

async function readError(response: Response): Promise<string> {
  const body = (await response.json().catch(() => ({}))) as ApiError;
  return body.error?.message ?? "Request failed.";
}

function statusVariant(
  status: string,
): "success" | "warning" | "destructive" | "outline" | "secondary" {
  switch (status) {
    case "submitted":
      return "success";
    case "failed":
    case "needs_user_action":
      return "destructive";
    case "queued":
    case "in_progress":
      return "warning";
    case "cancelled":
      return "outline";
    default:
      return "secondary";
  }
}

export function SubmissionWorkspace({ jobId, initial, approvedAnswers }: Props) {
  const router = useRouter();
  const [detail, setDetail] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmPackage, setConfirmPackage] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [confirmAssisted, setConfirmAssisted] = useState(false);
  const [externalReference, setExternalReference] = useState("");
  const [legalConfirmations, setLegalConfirmations] = useState<Record<string, boolean>>(
    {},
  );

  const legal = detail.snapshot.legalAttestations;
  const canSubmitAssisted = detail.application.status === "approved";

  async function refresh() {
    const response = await fetch(`/api/applications/${jobId}/submissions`, {
      cache: "no-store",
    });
    if (!response.ok) throw new Error(await readError(response));
    const body = (await response.json()) as { data: ApplicationDetail };
    setDetail(body.data);
  }

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed.");
    } finally {
      setBusy(null);
    }
  }

  async function approvePackage() {
    await run("approve", async () => {
      const response = await fetch(`/api/applications/${jobId}/package/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      if (!response.ok) throw new Error(await readError(response));
      await refresh();
      setConfirmPackage(false);
      setNotice("Package approved. Review the submission details before sending.");
    });
  }

  async function submitAssisted() {
    await run("submit", async () => {
      const response = await fetch(`/api/applications/${jobId}/submissions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "assisted",
          confirm: true,
          legalAttestationConfirmations: legal
            .filter((item) => legalConfirmations[item.answerId])
            .map((item) => ({ answerId: item.answerId, confirm: true })),
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      await refresh();
      setConfirmSubmit(false);
      setNotice(
        "Assisted submission prepared. Complete it on the destination site, then mark it complete.",
      );
    });
  }

  async function retry(submissionId: string) {
    await run(`retry:${submissionId}`, async () => {
      const response = await fetch(`/api/submissions/${submissionId}/retry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      if (!response.ok) throw new Error(await readError(response));
      await refresh();
      setNotice("Retry attempted.");
    });
  }

  async function cancel(submissionId: string) {
    await run(`cancel:${submissionId}`, async () => {
      const response = await fetch(`/api/submissions/${submissionId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      if (!response.ok) throw new Error(await readError(response));
      await refresh();
    });
  }

  async function completeAssisted(submissionId: string) {
    await run(`complete:${submissionId}`, async () => {
      const response = await fetch(`/api/submissions/${submissionId}/complete-assisted`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirm: true,
          externalReference: externalReference.trim() || undefined,
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      await refresh();
      setConfirmAssisted(false);
      setNotice("Assisted submission marked as completed by you.");
    });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-3">
              <span>Package</span>
              <Badge
                variant={detail.application.status === "approved" ? "success" : "warning"}
              >
                {detail.state}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-2">
              <Badge variant="outline">Job: {detail.snapshot.jobTitle}</Badge>
              <Badge variant="outline">{detail.snapshot.employer}</Badge>
              <Badge variant="outline">
                Artifacts: {detail.snapshot.artifacts.length}
              </Badge>
            </div>
            <div>
              <p className="text-muted-foreground">Destination</p>
              <a
                className="text-primary inline-flex items-center gap-1 underline underline-offset-4"
                href={detail.snapshot.destinationUrl}
                rel="noreferrer"
                target="_blank"
              >
                {detail.snapshot.destinationUrl} <ExternalLink className="size-3" />
              </a>
            </div>

            {detail.snapshot.blockers.length > 0 ? (
              <div className="border-destructive/30 bg-destructive/5 rounded-md border p-3">
                <p className="text-destructive mb-2 flex items-center gap-2 font-medium">
                  <AlertTriangle className="size-4" /> Blocking issues
                </p>
                <ul className="text-destructive list-disc space-y-1 pl-5">
                  {detail.snapshot.blockers.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3 text-emerald-700">
                <p className="flex items-center gap-2 font-medium">
                  <CheckCircle2 className="size-4" /> No blocking issues detected.
                </p>
              </div>
            )}

            {detail.snapshot.warnings.length > 0 && (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3">
                <p className="mb-2 font-medium text-amber-800">Warnings</p>
                <ul className="list-disc space-y-1 pl-5 text-amber-900">
                  {detail.snapshot.warnings.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <p className="mb-2 font-medium">Included artifacts</p>
              <ul className="space-y-2">
                {detail.snapshot.artifacts.map((artifact) => (
                  <li
                    key={`${artifact.artifactType}-${artifact.sourceId}-${artifact.version}`}
                    className="rounded-md border p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{artifact.artifactType}</Badge>
                      <span className="font-medium">{artifact.title}</span>
                      <span className="text-muted-foreground">v{artifact.version}</span>
                    </div>
                  </li>
                ))}
                {detail.snapshot.artifacts.length === 0 && (
                  <li className="text-muted-foreground">No approved artifacts yet.</li>
                )}
              </ul>
            </div>

            <div className="space-y-3 rounded-md border p-3">
              <Label className="flex items-start gap-2">
                <Checkbox
                  checked={confirmPackage}
                  onCheckedChange={(v) => setConfirmPackage(v === true)}
                />
                <span>
                  I reviewed this package and approve it for submission use. Approved
                  artifacts are immutable; edits create new versions.
                </span>
              </Label>
              <Button
                disabled={!confirmPackage || busy !== null}
                onClick={approvePackage}
              >
                {busy === "approve" ? (
                  <Loader2 className="mr-2 size-4 animate-spin" />
                ) : null}
                Approve package
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Submit</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p className="text-muted-foreground">
              Direct API submission is unavailable unless a documented, authorized
              connector is configured. Assisted submission never posts on your behalf.
            </p>

            {legal.length > 0 && (
              <div className="space-y-3 rounded-md border border-amber-500/30 bg-amber-500/5 p-3">
                <p className="flex items-center gap-2 font-medium text-amber-900">
                  <ShieldAlert className="size-4" /> Legal/work-authorisation
                  confirmations required
                </p>
                {legal.map((item) => (
                  <Label key={item.answerId} className="flex items-start gap-2">
                    <Checkbox
                      checked={Boolean(legalConfirmations[item.answerId])}
                      onCheckedChange={(v) =>
                        setLegalConfirmations((current) => ({
                          ...current,
                          [item.answerId]: v === true,
                        }))
                      }
                    />
                    <span>
                      <span className="font-medium">{item.questionText}</span>
                      <span className="text-muted-foreground block">
                        {item.answerText}
                      </span>
                    </span>
                  </Label>
                ))}
              </div>
            )}

            <Label className="flex items-start gap-2">
              <Checkbox
                checked={confirmSubmit}
                onCheckedChange={(v) => setConfirmSubmit(v === true)}
              />
              <span>
                I confirm I want to prepare this assisted submission now. I understand
                JobHunter will not falsely mark it as submitted until I confirm
                completion.
              </span>
            </Label>

            <div className="flex flex-wrap gap-2">
              <Button
                disabled={
                  !canSubmitAssisted ||
                  !confirmSubmit ||
                  busy !== null ||
                  legal.some((item) => !legalConfirmations[item.answerId])
                }
                onClick={submitAssisted}
              >
                {busy === "submit" ? (
                  <Loader2 className="mr-2 size-4 animate-spin" />
                ) : (
                  <Send className="mr-2 size-4" />
                )}
                Start assisted submission
              </Button>
            </div>

            {error && <FormMessage type="error" message={error} />}
            {notice && <FormMessage type="success" message={notice} />}
          </CardContent>
        </Card>
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Submission history</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {detail.submissions.length === 0 ? (
              <p className="text-muted-foreground text-sm">No submissions yet.</p>
            ) : (
              detail.submissions.map((item) => (
                <div
                  key={item.submission.id}
                  className="space-y-3 rounded-md border p-3 text-sm"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={statusVariant(item.submission.status)}>
                      {item.submission.status}
                    </Badge>
                    <Badge variant="outline">{item.submission.mode}</Badge>
                    <span className="text-muted-foreground">
                      {item.submission.providerKey}
                    </span>
                  </div>
                  <p>{item.nextAction}</p>
                  <p className="text-muted-foreground break-all">
                    Idempotency: {item.submission.idempotencyKey}
                  </p>
                  {item.submission.failureMessage && (
                    <p className="text-destructive">{item.submission.failureMessage}</p>
                  )}
                  {item.submission.externalSubmissionId && (
                    <p className="text-muted-foreground">
                      External reference: {item.submission.externalSubmissionId}
                    </p>
                  )}

                  {item.submission.mode === "assisted" &&
                    item.submission.status === "needs_user_action" && (
                      <div className="bg-muted/40 space-y-2 rounded-md p-3">
                        <Label htmlFor={`ref-${item.submission.id}`}>
                          External reference (optional)
                        </Label>
                        <Input
                          id={`ref-${item.submission.id}`}
                          value={externalReference}
                          onChange={(e) => setExternalReference(e.target.value)}
                          placeholder="Confirmation number or note"
                        />
                        <Label className="flex items-start gap-2">
                          <Checkbox
                            checked={confirmAssisted}
                            onCheckedChange={(v) => setConfirmAssisted(v === true)}
                          />
                          <span>
                            I completed this submission on the destination site myself.
                          </span>
                        </Label>
                        <Button
                          size="sm"
                          disabled={!confirmAssisted || busy !== null}
                          onClick={() => completeAssisted(item.submission.id)}
                        >
                          {busy === `complete:${item.submission.id}` ? (
                            <Loader2 className="mr-2 size-4 animate-spin" />
                          ) : null}
                          Mark as completed
                        </Button>
                      </div>
                    )}

                  <div className="flex flex-wrap gap-2">
                    {item.canRetry && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy !== null}
                        onClick={() => retry(item.submission.id)}
                      >
                        {busy === `retry:${item.submission.id}` ? (
                          <Loader2 className="mr-2 size-4 animate-spin" />
                        ) : null}
                        Retry
                      </Button>
                    )}
                    {item.canCancel && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy !== null}
                        onClick={() => cancel(item.submission.id)}
                      >
                        Cancel
                      </Button>
                    )}
                  </div>

                  {item.attempts.length > 0 && (
                    <details>
                      <summary className="text-muted-foreground cursor-pointer">
                        Attempt history
                      </summary>
                      <ul className="mt-2 space-y-1">
                        {item.attempts.map((attempt) => (
                          <li key={attempt.id}>
                            #{attempt.attemptNo} {attempt.status}
                            {attempt.errorCode ? ` (${attempt.errorCode})` : ""}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Approved answers</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {approvedAnswers.length === 0 ? (
              <p className="text-muted-foreground">No approved answers yet.</p>
            ) : (
              approvedAnswers.map((answer) => (
                <div
                  key={answer.id}
                  className="flex items-center justify-between gap-2 rounded-md border p-2"
                >
                  <span className="line-clamp-2">{answer.questionText}</span>
                  {answer.legalSignificance ? (
                    <Badge variant="warning">Legal</Badge>
                  ) : (
                    <Badge variant="success">Approved</Badge>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
