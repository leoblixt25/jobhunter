"use client";

import { useEffect, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type AuditEvent = {
  id: string;
  eventType: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string | Date;
};

function fmt(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

function summarize(metadata: Record<string, unknown>): string {
  const entries = Object.entries(metadata ?? {}).slice(0, 4);
  if (entries.length === 0) return "—";
  return entries
    .map(
      ([key, value]) =>
        `${key}=${typeof value === "string" ? value : JSON.stringify(value)}`,
    )
    .join(", ");
}

export function AuditLog() {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/privacy/audit", { cache: "no-store" });
        const body = (await response.json().catch(() => ({}))) as {
          data?: { events?: AuditEvent[] };
          error?: { message?: string };
        };
        if (!response.ok)
          throw new Error(body.error?.message ?? "Failed to load audit events.");
        setEvents(body.data?.events ?? []);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load audit events.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Recent account activity</CardTitle>
        <CardDescription>
          Only safe metadata is shown. Secrets and raw document contents are not logged
          here.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <p className="text-muted-foreground text-sm">Loading audit events...</p>
        ) : null}
        {error ? <p className="text-destructive text-sm">{error}</p> : null}
        {!loading && !error && events.length === 0 ? (
          <p className="text-muted-foreground text-sm">No audit events yet.</p>
        ) : null}
        {events.map((event) => (
          <div key={event.id} className="rounded-md border p-3 text-sm">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <p className="font-medium">{event.eventType}</p>
              <p className="text-muted-foreground text-xs">{fmt(event.createdAt)}</p>
            </div>
            <p className="text-muted-foreground text-xs">
              {event.entityType}
              {event.entityId ? ` • ${event.entityId}` : ""}
            </p>
            <p className="text-muted-foreground mt-1 text-xs break-words">
              {summarize(event.metadata)}
            </p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
