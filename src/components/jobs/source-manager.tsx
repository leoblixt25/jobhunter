"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Trash2 } from "lucide-react";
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
import type { JobSourceProviderId } from "@/lib/jobs/types";

type SourceDto = {
  id: string;
  provider: JobSourceProviderId;
  displayName: string;
  enabled: boolean;
  config: Record<string, unknown>;
  lastError: string | null;
  lastSyncedAt: string | null;
};

const configFields: Record<
  JobSourceProviderId,
  Array<{ key: string; label: string; placeholder: string }>
> = {
  greenhouse: [{ key: "boardToken", label: "Board token", placeholder: "acme" }],
  lever: [{ key: "company", label: "Company key", placeholder: "acme" }],
  manual_feed: [
    {
      key: "feedUrl",
      label: "HTTPS JSON feed URL",
      placeholder: "https://careers.example.com/jobs.json",
    },
    {
      key: "defaultEmployer",
      label: "Employer name (optional)",
      placeholder: "Example AB",
    },
  ],
};

export function SourceManager({ sources }: { sources: SourceDto[] }) {
  const router = useRouter();
  const [provider, setProvider] = useState<JobSourceProviderId>("greenhouse");
  const [displayName, setDisplayName] = useState("");
  const [config, setConfig] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/jobs/sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, displayName, config }),
      });
      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok)
        throw new Error(payload.error?.message ?? "Could not add source.");
      setMessage(`${displayName} added.`);
      setDisplayName("");
      setConfig({});
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add source.");
    } finally {
      setBusy(false);
    }
  }

  async function toggle(source: SourceDto) {
    const response = await fetch(`/api/jobs/sources/${source.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !source.enabled }),
    });
    if (response.ok) router.refresh();
  }

  async function remove(sourceId: string) {
    if (!window.confirm("Remove this source? Its jobs will also be removed.")) return;
    const response = await fetch(`/api/jobs/sources/${sourceId}`, { method: "DELETE" });
    if (response.ok) router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Authorised job sources</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {sources.length === 0 ? (
          <p className="text-muted-foreground text-sm">No sources configured yet.</p>
        ) : (
          <ul className="divide-border divide-y">
            {sources.map((source) => (
              <li
                key={source.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3"
              >
                <div className="min-w-0 space-y-1">
                  <p className="truncate text-sm font-medium">{source.displayName}</p>
                  <p className="text-muted-foreground text-xs">
                    {source.provider}
                    {source.lastError ? ` · ${source.lastError}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={source.enabled ? "success" : "secondary"}>
                    {source.enabled ? "enabled" : "paused"}
                  </Badge>
                  <Button size="sm" variant="outline" onClick={() => void toggle(source)}>
                    {source.enabled ? "Pause" : "Enable"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove ${source.displayName}`}
                    onClick={() => void remove(source.id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <form
          onSubmit={add}
          className="border-border bg-muted/20 space-y-3 rounded-lg border p-4"
        >
          <p className="text-sm font-medium">Add a source</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="source-provider">Provider</Label>
              <Select
                value={provider}
                onValueChange={(value) => setProvider(value as JobSourceProviderId)}
              >
                <SelectTrigger id="source-provider">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="greenhouse">Greenhouse public board</SelectItem>
                  <SelectItem value="lever">Lever public postings</SelectItem>
                  <SelectItem value="manual_feed">Authorised JSON feed</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="source-name">Display name</Label>
              <Input
                id="source-name"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="Acme careers"
              />
            </div>
          </div>
          {configFields[provider].map((field) => (
            <div key={field.key} className="space-y-2">
              <Label htmlFor={`source-${field.key}`}>{field.label}</Label>
              <Input
                id={`source-${field.key}`}
                value={config[field.key] ?? ""}
                placeholder={field.placeholder}
                onChange={(event) =>
                  setConfig((current) => ({
                    ...current,
                    [field.key]: event.target.value,
                  }))
                }
              />
            </div>
          ))}
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            Add source
          </Button>
          {error ? <FormMessage type="error" message={error} /> : null}
          {message ? <FormMessage type="success" message={message} /> : null}
        </form>
      </CardContent>
    </Card>
  );
}
