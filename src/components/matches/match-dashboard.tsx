"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, Bookmark, ExternalLink, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormMessage } from "@/components/auth/form-message";
import { matchViews, type MatchViewName } from "@/lib/matching/views";

type CheckDto = {
  factor: string;
  importance: "mandatory" | "preferred";
  status: "matched" | "partial" | "missing" | "unknown";
  reason: string;
  evidence: string[];
};

type MatchDto = {
  id: string;
  overallScore: number;
  skillScore: number;
  experienceScore: number;
  locationScore: number;
  salaryScore: number;
  verdict: "strong" | "moderate" | "weak";
  strongAreas: CheckDto[];
  missingQualifications: CheckDto[];
  concerns: CheckDto[];
  reasons: CheckDto[];
};

type JobDto = {
  id: string;
  title: string;
  employer: string;
  location: string | null;
  remoteStatus: string;
  applicationUrl: string;
  postedAt: string | null;
};

type ItemDto = {
  job: JobDto;
  match: MatchDto | null;
  state: "new" | "saved" | "rejected" | null;
};

type DashboardResponse = {
  data?: { items: ItemDto[]; total: number };
  error?: { message?: string };
};

const labels: Record<MatchViewName, string> = {
  recommended: "Recommended",
  new: "New",
  saved: "Saved",
  rejected: "Rejected",
};

function CheckList({ title, items }: { title: string; items: CheckDto[] }) {
  if (!items.length) return null;
  return (
    <div className="space-y-1">
      <p className="text-xs font-semibold tracking-wide uppercase">{title}</p>
      <ul className="text-muted-foreground space-y-1 text-xs">
        {items.map((item, index) => (
          <li key={`${item.reason}-${index}`} className="flex flex-wrap gap-2">
            <Badge variant={item.status === "matched" ? "success" : "outline"}>
              {item.importance}
            </Badge>
            <span>{item.reason}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MatchDashboard({
  initialItems,
  initialTotal,
  minScore,
}: {
  initialItems: ItemDto[];
  initialTotal: number;
  minScore: number;
}) {
  const router = useRouter();
  const [view, setView] = useState<MatchViewName>("recommended");
  const [items, setItems] = useState(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [busyJob, setBusyJob] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const limit = 20;

  async function load(nextView: MatchViewName, nextOffset = 0) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/matches?view=${nextView}&minScore=${minScore}&limit=${limit}&offset=${nextOffset}`,
      );
      const payload = (await response.json()) as DashboardResponse;
      if (!response.ok || !payload.data) {
        throw new Error(payload.error?.message ?? "Could not load matches.");
      }
      setItems(payload.data.items);
      setTotal(payload.data.total);
      setOffset(nextOffset);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load matches.");
    } finally {
      setBusy(false);
    }
  }

  async function score(jobId?: string) {
    setBusy(true);
    setBusyJob(jobId ?? null);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(jobId ? { jobId } : {}),
      });
      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok)
        throw new Error(payload.error?.message ?? "Could not score jobs.");
      setNotice(jobId ? "Job scored." : "All active jobs scored.");
      await load(view, offset);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not score jobs.");
    } finally {
      setBusy(false);
      setBusyJob(null);
    }
  }

  async function setState(jobId: string, state: "new" | "saved" | "rejected") {
    setBusyJob(jobId);
    setError(null);
    try {
      const response = await fetch(`/api/matches/${jobId}/state`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state }),
      });
      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok)
        throw new Error(payload.error?.message ?? "Could not update job state.");
      await load(view, offset);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update job state.");
    } finally {
      setBusyJob(null);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">Match views</CardTitle>
          <Button size="sm" disabled={busy} onClick={() => void score()}>
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Score active jobs
          </Button>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {matchViews.map((name) => (
            <Button
              key={name}
              size="sm"
              variant={view === name ? "default" : "outline"}
              onClick={() => {
                setView(name);
                void load(name, 0);
              }}
            >
              {labels[name]}
            </Button>
          ))}
        </CardContent>
      </Card>

      {error ? <FormMessage type="error" message={error} /> : null}
      {notice ? <FormMessage type="success" message={notice} /> : null}

      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">
            {total} job{total === 1 ? "" : "s"} in {labels[view].toLowerCase()}
          </CardTitle>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={offset === 0 || busy}
              onClick={() => void load(view, Math.max(0, offset - limit))}
            >
              Previous
            </Button>
            <span className="text-muted-foreground text-xs">
              {total ? offset + 1 : 0}–{Math.min(total, offset + limit)}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={offset + limit >= total || busy}
              onClick={() => void load(view, offset + limit)}
            >
              Next
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {items.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No jobs in this view. Add sources and score active jobs first.
            </p>
          ) : (
            items.map(({ job, match, state }) => (
              <div key={job.id} className="border-border space-y-3 rounded-lg border p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold">{job.title}</p>
                    <p className="text-muted-foreground text-xs">
                      {job.employer}
                      {job.location ? ` · ${job.location}` : ""}
                      {` · ${job.remoteStatus}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {state ? <Badge variant="secondary">{state}</Badge> : null}
                    {match ? (
                      <>
                        <Badge
                          variant={match.verdict === "strong" ? "success" : "outline"}
                        >
                          {match.verdict}
                        </Badge>
                        <Badge variant="secondary">
                          {Math.round(match.overallScore)}/100
                        </Badge>
                      </>
                    ) : (
                      <Badge variant="outline">not scored</Badge>
                    )}
                  </div>
                </div>

                {match ? (
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="text-muted-foreground space-y-1 text-xs">
                      <p>
                        Skills {Math.round(match.skillScore)} · Experience{" "}
                        {Math.round(match.experienceScore)}
                      </p>
                      <p>
                        Location {Math.round(match.locationScore)} · Salary{" "}
                        {Math.round(match.salaryScore)}
                      </p>
                    </div>
                    <div className="space-y-2">
                      <CheckList title="Strong areas" items={match.strongAreas} />
                      <CheckList
                        title="Missing qualifications"
                        items={match.missingQualifications}
                      />
                      <CheckList title="Concerns" items={match.concerns.slice(0, 3)} />
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void score(job.id)}
                  >
                    {busyJob === job.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Sparkles className="h-3 w-3" />
                    )}
                    Score
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || state === "saved"}
                    onClick={() => void setState(job.id, "saved")}
                  >
                    <Bookmark className="h-3 w-3" /> Save
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy || state === "rejected"}
                    onClick={() => void setState(job.id, "rejected")}
                  >
                    <Ban className="h-3 w-3" /> Reject
                  </Button>
                  <a
                    className="text-primary ml-auto inline-flex items-center gap-1 text-sm font-medium underline underline-offset-4"
                    href={job.applicationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Original job <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
