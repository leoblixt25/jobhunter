"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Loader2, RefreshCw, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormMessage } from "@/components/auth/form-message";
import type { RemoteStatus } from "@/lib/jobs/types";

export type JobDto = {
  id: string;
  title: string;
  employer: string;
  location: string | null;
  remoteStatus: RemoteStatus;
  salaryText: string | null;
  employmentType: string | null;
  postedAt: string | null;
  applicationUrl: string;
  status: string;
  sourceId: string;
  requiredSkills: string[];
  preferredSkills: string[];
  responsibilityCount: number;
};

type SearchResponse = {
  data?: {
    jobs: JobDto[];
    total: number;
    warnings: string[];
    sources: Array<{
      provider: string;
      status: string;
      jobsFound: number;
      error?: string;
    }>;
  };
  error?: { message?: string };
};

function toDto(job: Record<string, unknown>): JobDto {
  return {
    id: String(job.id),
    title: String(job.title),
    employer: String(job.employer),
    location: typeof job.location === "string" ? job.location : null,
    remoteStatus: (job.remoteStatus as RemoteStatus) ?? "unknown",
    salaryText: typeof job.salaryText === "string" ? job.salaryText : null,
    employmentType: typeof job.employmentType === "string" ? job.employmentType : null,
    postedAt: typeof job.postedAt === "string" ? job.postedAt : null,
    applicationUrl: String(job.applicationUrl),
    status: String(job.status),
    sourceId: String(job.sourceId),
    requiredSkills: Array.isArray(job.requiredSkills)
      ? (job.requiredSkills as string[])
      : [],
    preferredSkills: Array.isArray(job.preferredSkills)
      ? (job.preferredSkills as string[])
      : [],
    responsibilityCount: Array.isArray(job.responsibilities)
      ? job.responsibilities.length
      : 0,
  };
}

export function JobSearch({
  initialJobs,
  initialTotal,
}: {
  initialJobs: JobDto[];
  initialTotal: number;
}) {
  const router = useRouter();
  const [keywords, setKeywords] = useState("");
  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [remote, setRemote] = useState<RemoteStatus | "any">("any");
  const [checkExpired, setCheckExpired] = useState(false);
  const [jobs, setJobs] = useState(initialJobs);
  const [total, setTotal] = useState(initialTotal);
  const limit = 20;
  const [offset, setOffset] = useState(0);
  const [running, setRunning] = useState(false);
  const [busyJob, setBusyJob] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  async function search(nextOffset = 0) {
    setRunning(true);
    setError(null);
    setWarnings([]);
    try {
      const response = await fetch("/api/jobs/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          keywords: keywords || undefined,
          title: title || undefined,
          location: location || undefined,
          remoteStatus: remote === "any" ? undefined : remote,
          limit,
          offset: nextOffset,
          checkExpired,
        }),
      });
      const payload = (await response.json()) as SearchResponse;
      if (!response.ok || !payload.data) {
        throw new Error(payload.error?.message ?? "Job search failed.");
      }
      setJobs(payload.data.jobs.map(toDto));
      setTotal(payload.data.total);
      setOffset(nextOffset);
      setWarnings(payload.data.warnings);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Job search failed.");
    } finally {
      setRunning(false);
    }
  }

  async function refreshStatus(jobId: string) {
    setBusyJob(jobId);
    try {
      const response = await fetch(`/api/jobs/${jobId}/refresh`, { method: "POST" });
      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok)
        throw new Error(payload.error?.message ?? "Could not refresh status.");
      router.refresh();
      await search(offset);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not refresh status.");
    } finally {
      setBusyJob(null);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Search discovered jobs</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void search(0);
            }}
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="space-y-2">
              <Label htmlFor="job-keywords">Keywords</Label>
              <Input
                id="job-keywords"
                value={keywords}
                onChange={(event) => setKeywords(event.target.value)}
                placeholder="typescript remote"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="job-title">Title contains</Label>
              <Input
                id="job-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Engineer"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="job-location">Location contains</Label>
              <Input
                id="job-location"
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                placeholder="Stockholm"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="job-remote">Work mode</Label>
              <Select
                value={remote}
                onValueChange={(value) => setRemote(value as RemoteStatus | "any")}
              >
                <SelectTrigger id="job-remote">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">Any</SelectItem>
                  <SelectItem value="remote">Remote</SelectItem>
                  <SelectItem value="hybrid">Hybrid</SelectItem>
                  <SelectItem value="onsite">On-site</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <label className="text-muted-foreground flex items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                checked={checkExpired}
                onChange={(event) => setCheckExpired(event.target.checked)}
              />
              Check older listings for expiry during this search
            </label>
            <div className="flex items-end sm:col-span-2">
              <Button type="submit" disabled={running}>
                {running ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Search className="h-4 w-4" />
                )}
                Search sources
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {error ? <FormMessage type="error" message={error} /> : null}
      {warnings.map((warning) => (
        <FormMessage key={warning} type="error" message={warning} />
      ))}

      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">
            {total} normalised job{total === 1 ? "" : "s"}
          </CardTitle>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={offset === 0 || running}
              onClick={() => void search(Math.max(0, offset - limit))}
            >
              Previous
            </Button>
            <span className="text-muted-foreground text-xs">
              {offset + 1}–{Math.min(total, offset + limit)}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={offset + limit >= total || running}
              onClick={() => void search(offset + limit)}
            >
              Next
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {jobs.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No jobs yet. Add an authorised source and run a search.
            </p>
          ) : (
            jobs.map((job) => (
              <div key={job.id} className="border-border rounded-lg border p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold">{job.title}</p>
                    <p className="text-muted-foreground text-xs">
                      {job.employer}
                      {job.location ? ` · ${job.location}` : ""}
                      {job.postedAt ? ` · ${job.postedAt.slice(0, 10)}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={job.remoteStatus === "remote" ? "success" : "outline"}
                    >
                      {job.remoteStatus}
                    </Badge>
                    <Badge
                      variant={job.status === "active" ? "secondary" : "destructive"}
                    >
                      {job.status}
                    </Badge>
                  </div>
                </div>
                <div className="text-muted-foreground mt-3 flex flex-wrap gap-2 text-xs">
                  {job.salaryText ? <span>{job.salaryText}</span> : null}
                  {job.employmentType ? <span>{job.employmentType}</span> : null}
                  {job.requiredSkills.slice(0, 6).map((skill) => (
                    <Badge key={skill} variant="outline">
                      {skill}
                    </Badge>
                  ))}
                  {job.responsibilityCount > 0 ? (
                    <span>{job.responsibilityCount} responsibilities</span>
                  ) : null}
                </div>
                <div className="mt-3 flex flex-wrap gap-3">
                  <a
                    className="text-primary inline-flex items-center gap-1 text-sm font-medium underline underline-offset-4"
                    href={job.applicationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Original application <ExternalLink className="h-3 w-3" />
                  </a>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busyJob === job.id}
                    onClick={() => void refreshStatus(job.id)}
                  >
                    {busyJob === job.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3 w-3" />
                    )}
                    Check status
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
