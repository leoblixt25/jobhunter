"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormMessage } from "@/components/auth/form-message";

type Settings = {
  approvalMode: "manual" | "confirmed_auto";
  autoSubmitEnabled: boolean;
  autoSubmitRequiresIndividualConfirmation: boolean;
  autoSubmitMaxPerDay: number;
};

const defaults: Settings = {
  approvalMode: "manual",
  autoSubmitEnabled: false,
  autoSubmitRequiresIndividualConfirmation: true,
  autoSubmitMaxPerDay: 0,
};

export function SubmissionSettingsForm() {
  const [settings, setSettings] = useState<Settings>(defaults);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/settings/submission", { cache: "no-store" });
        const body = (await response.json()) as {
          data?: { settings?: Settings };
          error?: { message?: string };
        };
        if (!response.ok)
          throw new Error(body.error?.message ?? "Failed to load settings.");
        if (body.data?.settings) setSettings(body.data.settings);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load settings.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function save() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/settings/submission", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const body = (await response.json()) as {
        data?: { settings?: Settings };
        error?: { message?: string };
      };
      if (!response.ok)
        throw new Error(body.error?.message ?? "Failed to save settings.");
      if (body.data?.settings) setSettings(body.data.settings);
      setNotice("Submission settings saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Submission safety</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-muted-foreground">
          Manual approval is the default. Direct auto-submission is only possible when a
          documented, authorized connector exists and every legal attestation is
          individually confirmed.
        </p>

        {loading ? (
          <p className="text-muted-foreground flex items-center gap-2">
            <Loader2 className="size-4 animate-spin" /> Loading…
          </p>
        ) : (
          <>
            <Label className="flex items-start gap-2">
              <Checkbox
                checked={settings.autoSubmitEnabled}
                onCheckedChange={(v) =>
                  setSettings((current) => ({
                    ...current,
                    autoSubmitEnabled: v === true,
                    approvalMode: v === true ? "confirmed_auto" : "manual",
                  }))
                }
              />
              <span>
                Enable confirmed auto-submission for eligible authorized connectors.
              </span>
            </Label>

            <Label className="flex items-start gap-2 opacity-80">
              <Checkbox checked={true} disabled />
              <span>
                Require individual confirmation for legal/work-authorisation attestations
                (always on).
              </span>
            </Label>

            <div className="max-w-xs space-y-2">
              <Label htmlFor="max-per-day">
                Max auto-submissions per day (0 = disabled)
              </Label>
              <Input
                id="max-per-day"
                type="number"
                min={0}
                max={100}
                value={settings.autoSubmitMaxPerDay}
                onChange={(e) =>
                  setSettings((current) => ({
                    ...current,
                    autoSubmitMaxPerDay: Number(e.target.value || 0),
                  }))
                }
              />
            </div>

            {error && <FormMessage type="error" message={error} />}
            {notice && <FormMessage type="success" message={notice} />}

            <Button disabled={saving} onClick={save}>
              {saving ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
              Save submission settings
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
