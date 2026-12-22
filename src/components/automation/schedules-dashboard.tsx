"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarClock, Pause, Play, PlayCircle, Plus, Trash2 } from "lucide-react";
import { FormMessage } from "@/components/auth/form-message";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  AutomationPreferencesInput,
  CreateScheduleInput,
} from "@/lib/validation/automation";

type Schedule = {
  id: string;
  savedSearchId: string;
  name: string;
  cadence: "hourly" | "daily" | "weekly" | "monthly";
  timeOfDay: string;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  timezone: string;
  paused: boolean;
  matchThreshold: number;
  autoPrepare: boolean;
  submissionMode: "off" | "assisted";
  nextRunAt: string | Date;
  lastRunAt: string | Date | null;
  lastError: string | null;
};

type Run = {
  id: string;
  scheduleId: string | null;
  triggerType: string;
  status: string;
  scheduledFor: string | Date;
  startedAt: string | Date | null;
  finishedAt: string | Date | null;
  stats: Record<string, number>;
  errorCode: string | null;
  errorMessage: string | null;
};

type Task = {
  id: string;
  runId: string;
  taskType: string;
  status: string;
  attemptCount: number;
  maxAttempts: number;
  availableAt: string | Date;
  errorCode: string | null;
  errorMessage: string | null;
};

type Event = {
  id: string;
  runId: string | null;
  taskId: string | null;
  eventType: string;
  metadata: Record<string, unknown>;
  createdAt: string | Date;
};

type Dashboard = {
  preferences: AutomationPreferencesInput;
  schedules: Schedule[];
  runs: Run[];
  tasks: Task[];
  events: Event[];
};

type Message = { type: "error" | "success"; text: string };

const defaultPrefs: AutomationPreferencesInput = {
  enabled: false,
  timezone: "UTC",
  maxJobsPerRun: 25,
  maxDraftsPerRun: 5,
};

function fmt(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString();
}

function statusVariant(
  status: string,
): "default" | "secondary" | "destructive" | "outline" {
  if (["succeeded", "completed"].includes(status)) return "default";
  if (["failed", "dead_letter", "cancelled"].includes(status)) return "destructive";
  if (["running", "queued"].includes(status)) return "secondary";
  return "outline";
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const json = (await res.json().catch(() => ({}))) as {
    data?: T;
    error?: { message?: string };
  };
  if (!res.ok) throw new Error(json.error?.message ?? `Request failed (${res.status}).`);
  return json.data as T;
}

export function SchedulesDashboard() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<AutomationPreferencesInput>(defaultPrefs);

  // Create form
  const [name, setName] = useState("Daily job search");
  const [cadence, setCadence] = useState<CreateScheduleInput["cadence"]>("daily");
  const [timeOfDay, setTimeOfDay] = useState("09:00");
  const [timezone, setTimezone] = useState("UTC");
  const [dayOfWeek, setDayOfWeek] = useState("1");
  const [dayOfMonth, setDayOfMonth] = useState("1");
  const [matchThreshold, setMatchThreshold] = useState("65");
  const [autoPrepare, setAutoPrepare] = useState(false);
  const [submissionMode, setSubmissionMode] = useState<"off" | "assisted">("off");
  const [savedSearchId, setSavedSearchId] = useState("");
  const [keyword, setKeyword] = useState("");
  const [location, setLocation] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await api<Dashboard>("/api/automation");
      setData(next);
      setPrefs(next.preferences);
    } catch (error) {
      setMessage({
        type: "error",
        text: error instanceof Error ? error.message : "Could not load automation data.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const next = await api<Dashboard>("/api/automation");
        if (cancelled) return;
        setData(next);
        setPrefs(next.preferences);
        setTimezone(next.preferences.timezone || "UTC");
      } catch (error) {
        if (cancelled) return;
        setMessage({
          type: "error",
          text:
            error instanceof Error ? error.message : "Could not load automation data.",
        });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const runBusy = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setMessage(null);
    try {
      await fn();
      await load();
    } catch (error) {
      setMessage({
        type: "error",
        text: error instanceof Error ? error.message : "Action failed.",
      });
    } finally {
      setBusy(null);
    }
  };

  const savePrefs = () =>
    runBusy("prefs", async () => {
      await api("/api/automation", { method: "PUT", body: JSON.stringify(prefs) });
      setMessage({ type: "success", text: "Automation preferences saved." });
    });

  const createSchedule = () =>
    runBusy("create", async () => {
      const base = {
        name: name.trim(),
        cadence,
        timeOfDay,
        timezone: timezone.trim() || "UTC",
        matchThreshold: Number(matchThreshold) || 65,
        autoPrepare,
        submissionMode,
        paused: false,
        ...(cadence === "weekly" ? { dayOfWeek: Number(dayOfWeek) } : {}),
        ...(cadence === "monthly" ? { dayOfMonth: Number(dayOfMonth) } : {}),
      };
      let payload: Record<string, unknown>;
      if (savedSearchId.trim()) {
        payload = { ...base, savedSearchId: savedSearchId.trim() };
      } else {
        const filters: Record<string, string> = {};
        if (keyword.trim()) filters.keywords = keyword.trim();
        if (location.trim()) filters.location = location.trim();
        payload = {
          ...base,
          savedSearch: {
            name: `${name.trim()} search`,
            filters,
            sourceIds: [],
            enabled: true,
          },
        };
      }
      await api("/api/automation/schedules", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setMessage({ type: "success", text: "Schedule created." });
      setSavedSearchId("");
    });

  const scheduleAction = (id: string, action: "pause" | "resume" | "run" | "delete") =>
    runBusy(`${action}:${id}`, async () => {
      if (action === "delete") {
        await api(`/api/automation/schedules/${id}`, { method: "DELETE" });
        setMessage({ type: "success", text: "Schedule deleted." });
        return;
      }
      const method = "POST";
      const path =
        action === "run"
          ? `/api/automation/schedules/${id}/run`
          : `/api/automation/schedules/${id}/${action}`;
      const body = action === "run" ? JSON.stringify({}) : undefined;
      await api(path, { method, body });
      setMessage({
        type: "success",
        text: action === "run" ? "Schedule run started." : `Schedule ${action}d.`,
      });
    });

  const schedules = data?.schedules ?? [];
  const runs = data?.runs ?? [];
  const tasks = data?.tasks ?? [];
  const events = data?.events ?? [];

  const stats = {
    active: schedules.filter((s) => !s.paused).length,
    running: runs.filter((r) => r.status === "running" || r.status === "queued").length,
    total: schedules.length,
  };

  return (
    <div className="space-y-6">
      {message ? <FormMessage type={message.type} message={message.text} /> : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5" />
            Automation guardrails
          </CardTitle>
          <CardDescription>
            Assisted mode only prepares an application package for your manual review.
            JobHunter never submits applications externally and never bypasses platform
            protections.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={prefs.enabled}
              onCheckedChange={(v) => setPrefs((p) => ({ ...p, enabled: v === true }))}
            />
            Automation enabled
          </label>
          <div className="space-y-1">
            <Label htmlFor="prefs-timezone">Default timezone</Label>
            <Input
              id="prefs-timezone"
              value={prefs.timezone}
              onChange={(e) => setPrefs((p) => ({ ...p, timezone: e.target.value }))}
              placeholder="Europe/Stockholm"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="prefs-max-jobs">Max jobs per run</Label>
            <Input
              id="prefs-max-jobs"
              type="number"
              min={1}
              max={200}
              value={prefs.maxJobsPerRun}
              onChange={(e) =>
                setPrefs((p) => ({ ...p, maxJobsPerRun: Number(e.target.value) || 1 }))
              }
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="prefs-max-drafts">Max drafts per run</Label>
            <Input
              id="prefs-max-drafts"
              type="number"
              min={0}
              max={50}
              value={prefs.maxDraftsPerRun}
              onChange={(e) =>
                setPrefs((p) => ({ ...p, maxDraftsPerRun: Number(e.target.value) || 0 }))
              }
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-4">
            <Button onClick={savePrefs} disabled={busy === "prefs"}>
              {busy === "prefs" ? "Saving..." : "Save preferences"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Schedules</CardDescription>
            <CardTitle>{stats.total}</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-sm">
            {stats.active} active
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Runs in progress</CardDescription>
            <CardTitle>{stats.running}</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-sm">
            Queued or running
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Recent events</CardDescription>
            <CardTitle>{events.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-sm">
            Latest automation activity
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Create schedule</CardTitle>
          <CardDescription>
            Use an existing saved search ID, or create an inline saved search by
            keyword/location. Schedules run in the selected timezone.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="sched-name">Name</Label>
            <Input
              id="sched-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label>Cadence</Label>
            <Select
              value={cadence}
              onValueChange={(v) => setCadence(v as CreateScheduleInput["cadence"])}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="hourly">Hourly</SelectItem>
                <SelectItem value="daily">Daily</SelectItem>
                <SelectItem value="weekly">Weekly</SelectItem>
                <SelectItem value="monthly">Monthly</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="sched-time">Time of day (HH:MM)</Label>
            <Input
              id="sched-time"
              value={timeOfDay}
              onChange={(e) => setTimeOfDay(e.target.value)}
              placeholder="09:00"
            />
          </div>
          {cadence === "weekly" ? (
            <div className="space-y-1">
              <Label>Day of week</Label>
              <Select value={dayOfWeek} onValueChange={setDayOfWeek}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[
                    "Sunday",
                    "Monday",
                    "Tuesday",
                    "Wednesday",
                    "Thursday",
                    "Friday",
                    "Saturday",
                  ].map((d, i) => (
                    <SelectItem key={d} value={String(i)}>
                      {d}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          {cadence === "monthly" ? (
            <div className="space-y-1">
              <Label htmlFor="sched-dom">Day of month</Label>
              <Input
                id="sched-dom"
                type="number"
                min={1}
                max={31}
                value={dayOfMonth}
                onChange={(e) => setDayOfMonth(e.target.value)}
              />
            </div>
          ) : null}
          <div className="space-y-1">
            <Label htmlFor="sched-tz">Timezone</Label>
            <Input
              id="sched-tz"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              placeholder="Europe/Stockholm"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sched-threshold">Match threshold (%)</Label>
            <Input
              id="sched-threshold"
              type="number"
              min={0}
              max={100}
              value={matchThreshold}
              onChange={(e) => setMatchThreshold(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label>Submission mode</Label>
            <Select
              value={submissionMode}
              onValueChange={(v) => setSubmissionMode(v as "off" | "assisted")}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="off">Off (no package prep)</SelectItem>
                <SelectItem value="assisted">
                  Assisted (prepare for manual review)
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-3">
            <Checkbox
              checked={autoPrepare}
              onCheckedChange={(v) => setAutoPrepare(v === true)}
            />
            Auto-prepare matched applications (still requires manual review/confirmation)
          </label>
          <div className="space-y-1 rounded-md border p-3 sm:col-span-2 lg:col-span-3">
            <p className="text-sm font-medium">Search source</p>
            <p className="text-muted-foreground text-xs">
              Provide a saved search ID, or leave it empty and use inline
              keyword/location.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="sched-search-id">Saved search ID (optional)</Label>
                <Input
                  id="sched-search-id"
                  value={savedSearchId}
                  onChange={(e) => setSavedSearchId(e.target.value)}
                  placeholder="UUID"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sched-keyword">Keyword (inline search)</Label>
                <Input
                  id="sched-keyword"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="e.g. frontend engineer"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sched-location">Location (inline search)</Label>
                <Input
                  id="sched-location"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Stockholm"
                />
              </div>
            </div>
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <Button onClick={createSchedule} disabled={busy === "create" || !name.trim()}>
              <Plus className="mr-2 h-4 w-4" />
              {busy === "create" ? "Creating..." : "Create schedule"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Schedules</CardTitle>
          <CardDescription>
            Pause, resume, run now, or delete schedules. Next runs are timezone-aware.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {loading ? (
            <p className="text-muted-foreground text-sm">Loading schedules...</p>
          ) : null}
          {!loading && schedules.length === 0 ? (
            <p className="text-muted-foreground text-sm">No schedules yet.</p>
          ) : null}
          {schedules.map((s) => (
            <div key={s.id} className="rounded-lg border p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{s.name}</p>
                    <Badge variant={s.paused ? "outline" : "secondary"}>
                      {s.paused ? "Paused" : "Active"}
                    </Badge>
                    <Badge variant="outline">{s.cadence}</Badge>
                    <Badge variant="outline">
                      {s.submissionMode === "assisted"
                        ? "Assisted prep"
                        : "No submission"}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground text-sm">
                    {s.timeOfDay} {s.timezone}{" "}
                    {s.cadence === "weekly" && s.dayOfWeek !== null
                      ? `(day ${s.dayOfWeek})`
                      : ""}
                    {s.cadence === "monthly" && s.dayOfMonth !== null
                      ? `(day ${s.dayOfMonth})`
                      : ""}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    Next: {fmt(s.nextRunAt)} · Last: {fmt(s.lastRunAt)} · Threshold:{" "}
                    {s.matchThreshold}% · Auto-prepare: {s.autoPrepare ? "yes" : "no"}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    Saved search: {s.savedSearchId}
                  </p>
                  {s.lastError ? (
                    <p className="text-destructive text-xs">Last error: {s.lastError}</p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  {s.paused ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy === `resume:${s.id}`}
                      onClick={() => void scheduleAction(s.id, "resume")}
                    >
                      <Play className="mr-1 h-4 w-4" />
                      Resume
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy === `pause:${s.id}`}
                      onClick={() => void scheduleAction(s.id, "pause")}
                    >
                      <Pause className="mr-1 h-4 w-4" />
                      Pause
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === `run:${s.id}`}
                    onClick={() => void scheduleAction(s.id, "run")}
                  >
                    <PlayCircle className="mr-1 h-4 w-4" />
                    Run now
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={busy === `delete:${s.id}`}
                    onClick={() => void scheduleAction(s.id, "delete")}
                  >
                    <Trash2 className="mr-1 h-4 w-4" />
                    Delete
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Run history</CardTitle>
            <CardDescription>Recent automation runs and their outcomes.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {!loading && runs.length === 0 ? (
              <p className="text-muted-foreground text-sm">No runs yet.</p>
            ) : null}
            {runs.slice(0, 20).map((r) => (
              <div key={r.id} className="rounded-md border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={statusVariant(r.status)}>{r.status}</Badge>
                  <span className="text-muted-foreground">{r.triggerType}</span>
                  <span className="text-muted-foreground">
                    scheduled {fmt(r.scheduledFor)}
                  </span>
                </div>
                <p className="text-muted-foreground mt-1 text-xs">
                  Started: {fmt(r.startedAt)} · Finished: {fmt(r.finishedAt)}
                </p>
                {Object.keys(r.stats ?? {}).length > 0 ? (
                  <p className="text-muted-foreground mt-1 text-xs">
                    Stats:{" "}
                    {Object.entries(r.stats)
                      .map(([k, v]) => `${k}=${v}`)
                      .join(", ")}
                  </p>
                ) : null}
                {r.errorMessage ? (
                  <p className="text-destructive mt-1 text-xs">
                    {r.errorCode ? `${r.errorCode}: ` : ""}
                    {r.errorMessage}
                  </p>
                ) : null}
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Task history</CardTitle>
            <CardDescription>
              Pipeline task attempts, retries, and failures.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {!loading && tasks.length === 0 ? (
              <p className="text-muted-foreground text-sm">No tasks yet.</p>
            ) : null}
            {tasks.slice(0, 30).map((t) => (
              <div key={t.id} className="rounded-md border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={statusVariant(t.status)}>{t.status}</Badge>
                  <span className="font-medium">{t.taskType}</span>
                  <span className="text-muted-foreground">
                    attempt {t.attemptCount}/{t.maxAttempts}
                  </span>
                </div>
                <p className="text-muted-foreground mt-1 text-xs">
                  Available: {fmt(t.availableAt)}
                </p>
                {t.errorMessage ? (
                  <p className="text-destructive mt-1 text-xs">
                    {t.errorCode ? `${t.errorCode}: ` : ""}
                    {t.errorMessage}
                  </p>
                ) : null}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent events</CardTitle>
          <CardDescription>
            Audit-style automation events for observability.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {!loading && events.length === 0 ? (
            <p className="text-muted-foreground text-sm">No events yet.</p>
          ) : null}
          {events.slice(0, 20).map((e) => (
            <div
              key={e.id}
              className="flex flex-col gap-1 rounded-md border p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <span className="text-foreground font-medium">{e.eventType}</span>
                {e.runId ? (
                  <span className="text-muted-foreground">
                    {" "}
                    · run {e.runId.slice(0, 8)}
                  </span>
                ) : null}
              </div>
              <span className="text-muted-foreground">{fmt(e.createdAt)}</span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
