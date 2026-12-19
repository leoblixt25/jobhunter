"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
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
import { jobPreferencesSchema, type JobPreferencesInput } from "@/lib/validation/profile";

const defaultPreferences: JobPreferencesInput = {
  desiredTitles: [],
  desiredLocations: [],
  remoteMode: "any",
  employmentTypes: [],
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
  excludedCompanies: [],
  excludedKeywords: [],
  matching: {
    recommendedScore: 65,
    strongScore: 80,
    weights: {
      skills: 30,
      experience: 20,
      responsibilities: 10,
      industry: 5,
      seniority: 5,
      location: 10,
      remote: 5,
      salary: 10,
      languages: 3,
      workAuthorization: 2,
    },
  },
};

function csvToArray(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function arrayToCsv(items: string[]): string {
  return items.join(", ");
}

export function PreferencesForm({
  completeOnboarding = false,
  onSaved,
}: {
  completeOnboarding?: boolean;
  onSaved?: () => void;
}) {
  const [form, setForm] = useState<JobPreferencesInput>(defaultPreferences);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch("/api/profile/preferences");
        const payload = (await response.json()) as {
          data?: { preferences?: JobPreferencesInput };
          error?: { message?: string };
        };
        if (!response.ok)
          throw new Error(payload.error?.message ?? "Could not load preferences.");
        if (active && payload.data?.preferences) setForm(payload.data.preferences);
      } catch (err) {
        if (active)
          setError(err instanceof Error ? err.message : "Could not load preferences.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const parsed = jobPreferencesSchema.safeParse(form);
    if (!parsed.success) {
      setError("Please check the preference fields.");
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/profile/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preferences: parsed.data,
          completeOnboarding,
        }),
      });
      const payload = (await response.json()) as {
        error?: { message?: string };
        data?: { preferences?: JobPreferencesInput };
      };
      if (!response.ok)
        throw new Error(payload.error?.message ?? "Could not save preferences.");
      if (payload.data?.preferences) setForm(payload.data.preferences);
      setSuccess("Preferences saved.");
      onSaved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save preferences.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="text-muted-foreground flex items-center justify-center py-12">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading preferences…
      </div>
    );
  }

  return (
    <form onSubmit={save} className="space-y-6">
      {error ? <FormMessage type="error" message={error} /> : null}
      {success ? <FormMessage type="success" message={success} /> : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Target roles and locations</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Desired job titles" hint="Comma-separated">
            <Input
              value={arrayToCsv(form.desiredTitles)}
              onChange={(event) =>
                setForm({ ...form, desiredTitles: csvToArray(event.target.value) })
              }
              placeholder="Backend Engineer, Platform Engineer"
            />
          </Field>
          <Field label="Desired locations" hint="Comma-separated">
            <Input
              value={arrayToCsv(form.desiredLocations)}
              onChange={(event) =>
                setForm({ ...form, desiredLocations: csvToArray(event.target.value) })
              }
              placeholder="Stockholm, Remote EU"
            />
          </Field>
          <Field label="Remote mode">
            <Select
              value={form.remoteMode}
              onValueChange={(value) =>
                setForm({
                  ...form,
                  remoteMode: value as JobPreferencesInput["remoteMode"],
                })
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="any">Any</SelectItem>
                <SelectItem value="remote">Remote</SelectItem>
                <SelectItem value="hybrid">Hybrid</SelectItem>
                <SelectItem value="onsite">On-site</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Employment types">
            <Select
              value={form.employmentTypes[0] ?? "any"}
              onValueChange={(value) =>
                setForm({
                  ...form,
                  employmentTypes:
                    value === "any"
                      ? []
                      : [value as JobPreferencesInput["employmentTypes"][number]],
                })
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="any">Any</SelectItem>
                <SelectItem value="full_time">Full-time</SelectItem>
                <SelectItem value="part_time">Part-time</SelectItem>
                <SelectItem value="contract">Contract</SelectItem>
                <SelectItem value="internship">Internship</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Compensation</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <Field label="Minimum salary">
            <Input
              type="number"
              min={0}
              value={form.salaryMin ?? ""}
              onChange={(event) =>
                setForm({
                  ...form,
                  salaryMin: event.target.value ? Number(event.target.value) : null,
                })
              }
            />
          </Field>
          <Field label="Maximum salary">
            <Input
              type="number"
              min={0}
              value={form.salaryMax ?? ""}
              onChange={(event) =>
                setForm({
                  ...form,
                  salaryMax: event.target.value ? Number(event.target.value) : null,
                })
              }
            />
          </Field>
          <Field label="Currency">
            <Input
              maxLength={3}
              value={form.salaryCurrency ?? ""}
              onChange={(event) =>
                setForm({
                  ...form,
                  salaryCurrency: event.target.value.toUpperCase() || null,
                })
              }
              placeholder="SEK"
            />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Matching thresholds</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Recommended from" hint="0–100">
            <Input
              type="number"
              min={0}
              max={100}
              value={form.matching?.recommendedScore ?? 65}
              onChange={(event) =>
                setForm({
                  ...form,
                  matching: {
                    ...form.matching,
                    recommendedScore: Number(event.target.value),
                  },
                })
              }
            />
          </Field>
          <Field label="Strong match from" hint="0–100">
            <Input
              type="number"
              min={0}
              max={100}
              value={form.matching?.strongScore ?? 80}
              onChange={(event) =>
                setForm({
                  ...form,
                  matching: { ...form.matching, strongScore: Number(event.target.value) },
                })
              }
            />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Exclusions</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Excluded companies" hint="Comma-separated">
            <Input
              value={arrayToCsv(form.excludedCompanies)}
              onChange={(event) =>
                setForm({ ...form, excludedCompanies: csvToArray(event.target.value) })
              }
            />
          </Field>
          <Field label="Excluded keywords" hint="Comma-separated">
            <Input
              value={arrayToCsv(form.excludedKeywords)}
              onChange={(event) =>
                setForm({ ...form, excludedKeywords: csvToArray(event.target.value) })
              }
            />
          </Field>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" disabled={saving}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {saving
            ? "Saving…"
            : completeOnboarding
              ? "Finish onboarding"
              : "Save preferences"}
        </Button>
      </div>
    </form>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label>{label}</Label>
        {hint ? <span className="text-muted-foreground text-[11px]">{hint}</span> : null}
      </div>
      {children}
    </div>
  );
}
