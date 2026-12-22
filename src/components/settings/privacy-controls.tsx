"use client";

import { useEffect, useState } from "react";
import { Download, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormMessage } from "@/components/auth/form-message";

type Retention = { dataRetentionDays: number; aiRawDataRetentionDays: number };
type DeletionRequest = {
  id: string;
  status: "requested" | "completed" | "cancelled";
  requestedAt: string | Date;
  completedAt: string | Date | null;
};
type Message = { type: "error" | "success"; text: string };

const defaults: Retention = { dataRetentionDays: 365, aiRawDataRetentionDays: 30 };

function fmt(value: string | Date | null): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

async function readJson<T>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

export function PrivacyControls() {
  const [retention, setRetention] = useState<Retention>(defaults);
  const [requests, setRequests] = useState<DeletionRequest[]>([]);
  const [confirmation, setConfirmation] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Message | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [retentionRes, deletionRes] = await Promise.all([
          fetch("/api/privacy/retention", { cache: "no-store" }),
          fetch("/api/privacy/deletion", { cache: "no-store" }),
        ]);
        const retentionBody = await readJson<{
          data?: { settings?: Retention };
          error?: { message?: string };
        }>(retentionRes);
        const deletionBody = await readJson<{
          data?: { requests?: DeletionRequest[] };
          error?: { message?: string };
        }>(deletionRes);
        if (!retentionRes.ok)
          throw new Error(
            retentionBody.error?.message ?? "Failed to load retention settings.",
          );
        if (!deletionRes.ok)
          throw new Error(
            deletionBody.error?.message ?? "Failed to load deletion requests.",
          );
        if (retentionBody.data?.settings) setRetention(retentionBody.data.settings);
        setRequests(deletionBody.data?.requests ?? []);
      } catch (error) {
        setMessage({
          type: "error",
          text:
            error instanceof Error ? error.message : "Failed to load privacy controls.",
        });
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function saveRetention() {
    setBusy("save");
    setMessage(null);
    try {
      const response = await fetch("/api/privacy/retention", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(retention),
      });
      const body = await readJson<{
        data?: { settings?: Retention };
        error?: { message?: string };
      }>(response);
      if (!response.ok)
        throw new Error(body.error?.message ?? "Failed to save retention settings.");
      if (body.data?.settings) setRetention(body.data.settings);
      setMessage({ type: "success", text: "Retention settings saved." });
    } catch (error) {
      setMessage({
        type: "error",
        text:
          error instanceof Error ? error.message : "Failed to save retention settings.",
      });
    } finally {
      setBusy(null);
    }
  }

  async function downloadExport() {
    setBusy("export");
    setMessage(null);
    try {
      const response = await fetch("/api/privacy/export", { cache: "no-store" });
      if (!response.ok) {
        const body = await readJson<{ error?: { message?: string } }>(response);
        throw new Error(body.error?.message ?? "Failed to export data.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "jobhunter-data-export.json";
      link.click();
      URL.revokeObjectURL(url);
      setMessage({ type: "success", text: "Your data export was downloaded." });
    } catch (error) {
      setMessage({
        type: "error",
        text: error instanceof Error ? error.message : "Failed to export data.",
      });
    } finally {
      setBusy(null);
    }
  }

  async function requestDeletion() {
    setBusy("delete");
    setMessage(null);
    try {
      const response = await fetch("/api/privacy/deletion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmationPhrase: confirmation }),
      });
      const body = await readJson<{
        data?: { request?: DeletionRequest };
        error?: { message?: string };
      }>(response);
      if (!response.ok)
        throw new Error(body.error?.message ?? "Failed to request deletion.");
      if (body.data?.request)
        setRequests((current) => [
          body.data!.request!,
          ...current.filter((r) => r.id !== body.data!.request!.id),
        ]);
      setConfirmation("");
      setMessage({
        type: "success",
        text: "Deletion request queued. Your data is not deleted immediately; it will be processed after confirmation by the internal deletion workflow.",
      });
    } catch (error) {
      setMessage({
        type: "error",
        text: error instanceof Error ? error.message : "Failed to request deletion.",
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Privacy, export and deletion</CardTitle>
        <CardDescription>
          Download your own data, control retention settings, and request account
          deletion. Deletion is queued for processing and is not immediate.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {message ? <FormMessage type={message.type} message={message.text} /> : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="data-retention-days">Data retention (days)</Label>
            <Input
              id="data-retention-days"
              type="number"
              min={30}
              max={3650}
              value={retention.dataRetentionDays}
              onChange={(e) =>
                setRetention((current) => ({
                  ...current,
                  dataRetentionDays: Number(e.target.value || 30),
                }))
              }
              disabled={loading || busy !== null}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ai-retention-days">AI raw-data retention (days)</Label>
            <Input
              id="ai-retention-days"
              type="number"
              min={1}
              max={365}
              value={retention.aiRawDataRetentionDays}
              onChange={(e) =>
                setRetention((current) => ({
                  ...current,
                  aiRawDataRetentionDays: Number(e.target.value || 1),
                }))
              }
              disabled={loading || busy !== null}
            />
            <p className="text-muted-foreground text-xs">
              Minimizes retained AI request metadata. Raw prompts and CV contents should
              not be stored.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => void saveRetention()}
            disabled={loading || busy !== null}
          >
            {busy === "save" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Save retention settings
          </Button>
          <Button
            variant="outline"
            onClick={() => void downloadExport()}
            disabled={loading || busy !== null}
          >
            {busy === "export" ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Download className="mr-2 h-4 w-4" />
            )}
            Download my data
          </Button>
        </div>

        <div className="border-destructive/30 space-y-3 rounded-md border p-4">
          <div>
            <p className="text-destructive font-medium">Delete my data</p>
            <p className="text-muted-foreground text-sm">
              This queues a deletion request for your account data. It does{" "}
              <strong>not</strong> delete data immediately. Type{" "}
              <code>DELETE MY DATA</code> to confirm the request.
            </p>
          </div>
          <div className="max-w-sm space-y-2">
            <Label htmlFor="delete-confirmation">Confirmation phrase</Label>
            <Input
              id="delete-confirmation"
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              placeholder="DELETE MY DATA"
              disabled={busy !== null}
            />
          </div>
          <Button
            variant="destructive"
            onClick={() => void requestDeletion()}
            disabled={busy !== null || confirmation !== "DELETE MY DATA"}
          >
            {busy === "delete" ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="mr-2 h-4 w-4" />
            )}
            Request deletion
          </Button>
          {requests.length > 0 ? (
            <div className="space-y-2 text-sm">
              <p className="font-medium">Deletion requests</p>
              {requests.map((request) => (
                <div
                  key={request.id}
                  className="text-muted-foreground rounded border p-2"
                >
                  <span className="text-foreground font-medium">{request.status}</span> —
                  requested {fmt(request.requestedAt)}
                  {request.completedAt ? `, completed ${fmt(request.completedAt)}` : ""}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
