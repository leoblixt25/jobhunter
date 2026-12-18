"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Trash2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormMessage } from "@/components/auth/form-message";
import {
  profileSchema,
  type EmploymentInput,
  type EducationInput,
  type CertificationInput,
  type SkillInput,
  type LanguageInput,
  type WorkAuthorizationInput,
} from "@/lib/validation/profile";
import type { z } from "zod";

type ProfilePayload = z.infer<typeof profileSchema>;

const emptyEmployment: EmploymentInput = {
  company: "",
  title: "",
  employmentType: "full_time",
  startDate: "",
  endDate: "",
  isCurrent: false,
  location: "",
  description: "",
  achievements: [],
};

const emptyEducation: EducationInput = {
  institution: "",
  degree: "",
  fieldOfStudy: "",
  startDate: "",
  endDate: "",
  isCurrent: false,
  description: "",
};

const emptyCertification: CertificationInput = { name: "", issuer: "", date: "" };

const emptySkill: SkillInput = { name: "", category: "", level: "intermediate" };
const emptyLanguage: LanguageInput = {
  code: "en",
  name: "English",
  proficiency: "professional",
};

// Empty status is intentional: it forces an explicit, validated choice.
const emptyWorkAuthorization = {
  countryCode: "",
  status: "" as WorkAuthorizationInput["status"],
  permitDetails: "",
  needsSponsorship: false,
};

export function ProfileEditor({ onSaved }: { onSaved?: () => void }) {
  const [form, setForm] = useState<ProfilePayload>({
    headline: "",
    summary: "",
    phone: "",
    locationText: "",
    countryCode: "",
    linkedinUrl: "",
    portfolioUrl: "",
    workExperience: [],
    education: [],
    certifications: [],
    skills: [],
    languages: [],
    workAuthorization: undefined,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch("/api/profile");
        const payload = (await response.json()) as {
          data?: { profile?: ProfilePayload };
          error?: { message?: string };
        };
        if (!response.ok)
          throw new Error(payload.error?.message ?? "Could not load profile.");
        if (active && payload.data?.profile) setForm(payload.data.profile);
      } catch (err) {
        if (active)
          setError(err instanceof Error ? err.message : "Could not load profile.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  const canSubmit = useMemo(() => !loading && !saving, [loading, saving]);

  function patch(partial: Partial<ProfilePayload>) {
    setForm((current) => ({ ...current, ...partial }));
  }

  function setList<
    K extends "workExperience" | "education" | "certifications" | "skills" | "languages",
  >(key: K, value: ProfilePayload[K]) {
    patch({ [key]: value } as Partial<ProfilePayload>);
  }

  function patchWorkAuthorization(partial: Partial<WorkAuthorizationInput>) {
    patch({
      workAuthorization: {
        ...(form.workAuthorization ?? emptyWorkAuthorization),
        ...partial,
      },
    });
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    setFieldErrors({});

    const parsed = profileSchema.safeParse(form);
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join(".") || "form";
        if (!errors[key]) errors[key] = issue.message;
      }
      setFieldErrors(errors);
      setError("Please correct the highlighted fields.");
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const payload = (await response.json()) as {
        error?: { message?: string };
        data?: { profile?: ProfilePayload };
      };
      if (!response.ok)
        throw new Error(payload.error?.message ?? "Could not save profile.");
      if (payload.data?.profile) setForm(payload.data.profile);
      setSuccess("Profile saved.");
      onSaved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save profile.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="text-muted-foreground flex items-center justify-center py-12">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading profile…
      </div>
    );
  }

  return (
    <form onSubmit={save} className="space-y-6">
      {error ? <FormMessage type="error" message={error} /> : null}
      {success ? <FormMessage type="success" message={success} /> : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Basics</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Headline" error={fieldErrors.headline}>
            <Input
              value={form.headline ?? ""}
              onChange={(event) => patch({ headline: event.target.value })}
              placeholder="Senior Backend Engineer"
            />
          </Field>
          <Field label="Location" error={fieldErrors.locationText}>
            <Input
              value={form.locationText ?? ""}
              onChange={(event) => patch({ locationText: event.target.value })}
              placeholder="Stockholm, Sweden"
            />
          </Field>
          <Field label="Phone" error={fieldErrors.phone}>
            <Input
              value={form.phone ?? ""}
              onChange={(event) => patch({ phone: event.target.value })}
              placeholder="+46 …"
            />
          </Field>
          <Field label="Country code" error={fieldErrors.countryCode}>
            <Input
              value={form.countryCode ?? ""}
              maxLength={2}
              onChange={(event) =>
                patch({ countryCode: event.target.value.toUpperCase() })
              }
              placeholder="SE"
            />
          </Field>
          <Field label="LinkedIn URL" error={fieldErrors.linkedinUrl}>
            <Input
              value={form.linkedinUrl ?? ""}
              onChange={(event) => patch({ linkedinUrl: event.target.value })}
              placeholder="https://linkedin.com/in/…"
            />
          </Field>
          <Field label="Portfolio URL" error={fieldErrors.portfolioUrl}>
            <Input
              value={form.portfolioUrl ?? ""}
              onChange={(event) => patch({ portfolioUrl: event.target.value })}
              placeholder="https://…"
            />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Professional summary" error={fieldErrors.summary}>
              <Textarea
                rows={5}
                value={form.summary ?? ""}
                onChange={(event) => patch({ summary: event.target.value })}
                placeholder="A concise summary of your experience and strengths."
              />
            </Field>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Work experience</CardTitle>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setList("workExperience", [...form.workExperience, { ...emptyEmployment }])
            }
          >
            <Plus className="h-4 w-4" /> Add role
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {form.workExperience.length === 0 ? (
            <p className="text-muted-foreground text-sm">No employment records yet.</p>
          ) : (
            form.workExperience.map((item, index) => (
              <div key={index} className="border-border rounded-lg border p-4">
                <div className="mb-3 flex items-center justify-between">
                  <p className="text-sm font-medium">Role {index + 1}</p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove role ${index + 1}`}
                    onClick={() =>
                      setList(
                        "workExperience",
                        form.workExperience.filter((_, i) => i !== index),
                      )
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field
                    label="Company"
                    error={fieldErrors[`workExperience.${index}.company`]}
                  >
                    <Input
                      value={item.company}
                      onChange={(event) =>
                        setList(
                          "workExperience",
                          updateAt(form.workExperience, index, {
                            company: event.target.value,
                          }),
                        )
                      }
                    />
                  </Field>
                  <Field
                    label="Title"
                    error={fieldErrors[`workExperience.${index}.title`]}
                  >
                    <Input
                      value={item.title}
                      onChange={(event) =>
                        setList(
                          "workExperience",
                          updateAt(form.workExperience, index, {
                            title: event.target.value,
                          }),
                        )
                      }
                    />
                  </Field>
                  <Field label="Employment type">
                    <Select
                      value={item.employmentType ?? "other"}
                      onValueChange={(value) =>
                        setList(
                          "workExperience",
                          updateAt(form.workExperience, index, {
                            employmentType: value as EmploymentInput["employmentType"],
                          }),
                        )
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="full_time">Full-time</SelectItem>
                        <SelectItem value="part_time">Part-time</SelectItem>
                        <SelectItem value="contract">Contract</SelectItem>
                        <SelectItem value="internship">Internship</SelectItem>
                        <SelectItem value="other">Other</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Location">
                    <Input
                      value={item.location ?? ""}
                      onChange={(event) =>
                        setList(
                          "workExperience",
                          updateAt(form.workExperience, index, {
                            location: event.target.value,
                          }),
                        )
                      }
                    />
                  </Field>
                  <Field label="Start date">
                    <Input
                      value={item.startDate ?? ""}
                      placeholder="2022-01"
                      onChange={(event) =>
                        setList(
                          "workExperience",
                          updateAt(form.workExperience, index, {
                            startDate: event.target.value,
                          }),
                        )
                      }
                    />
                  </Field>
                  <Field label="End date">
                    <Input
                      value={item.endDate ?? ""}
                      disabled={item.isCurrent}
                      placeholder="2024-06"
                      onChange={(event) =>
                        setList(
                          "workExperience",
                          updateAt(form.workExperience, index, {
                            endDate: event.target.value,
                          }),
                        )
                      }
                    />
                  </Field>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={item.isCurrent}
                      onChange={(event) =>
                        setList(
                          "workExperience",
                          updateAt(form.workExperience, index, {
                            isCurrent: event.target.checked,
                          }),
                        )
                      }
                    />
                    Current role
                  </label>
                  <div className="sm:col-span-2">
                    <Field label="Description">
                      <Textarea
                        rows={3}
                        value={item.description ?? ""}
                        onChange={(event) =>
                          setList(
                            "workExperience",
                            updateAt(form.workExperience, index, {
                              description: event.target.value,
                            }),
                          )
                        }
                      />
                    </Field>
                  </div>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Education</CardTitle>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setList("education", [...form.education, { ...emptyEducation }])
            }
          >
            <Plus className="h-4 w-4" /> Add education
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {form.education.length === 0 ? (
            <p className="text-muted-foreground text-sm">No education records yet.</p>
          ) : (
            form.education.map((item, index) => (
              <div key={index} className="border-border rounded-lg border p-4">
                <div className="mb-3 flex items-center justify-between">
                  <p className="text-sm font-medium">Education {index + 1}</p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove education ${index + 1}`}
                    onClick={() =>
                      setList(
                        "education",
                        form.education.filter((_, i) => i !== index),
                      )
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field
                    label="Institution"
                    error={fieldErrors[`education.${index}.institution`]}
                  >
                    <Input
                      value={item.institution}
                      onChange={(event) =>
                        setList(
                          "education",
                          updateAt(form.education, index, {
                            institution: event.target.value,
                          }),
                        )
                      }
                    />
                  </Field>
                  <Field label="Degree" error={fieldErrors[`education.${index}.degree`]}>
                    <Input
                      value={item.degree}
                      onChange={(event) =>
                        setList(
                          "education",
                          updateAt(form.education, index, {
                            degree: event.target.value,
                          }),
                        )
                      }
                    />
                  </Field>
                  <Field label="Field of study">
                    <Input
                      value={item.fieldOfStudy ?? ""}
                      onChange={(event) =>
                        setList(
                          "education",
                          updateAt(form.education, index, {
                            fieldOfStudy: event.target.value,
                          }),
                        )
                      }
                    />
                  </Field>
                  <Field label="Location/period">
                    <Input
                      value={item.startDate ?? ""}
                      placeholder="Start (e.g. 2018-09)"
                      onChange={(event) =>
                        setList(
                          "education",
                          updateAt(form.education, index, {
                            startDate: event.target.value,
                          }),
                        )
                      }
                    />
                  </Field>
                  <Field label="End">
                    <Input
                      value={item.endDate ?? ""}
                      disabled={item.isCurrent}
                      placeholder="2022-06"
                      onChange={(event) =>
                        setList(
                          "education",
                          updateAt(form.education, index, {
                            endDate: event.target.value,
                          }),
                        )
                      }
                    />
                  </Field>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={item.isCurrent}
                      onChange={(event) =>
                        setList(
                          "education",
                          updateAt(form.education, index, {
                            isCurrent: event.target.checked,
                          }),
                        )
                      }
                    />
                    Current studies
                  </label>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Certifications</CardTitle>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setList("certifications", [
                ...form.certifications,
                { ...emptyCertification },
              ])
            }
          >
            <Plus className="h-4 w-4" /> Add certification
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {form.certifications.length === 0 ? (
            <p className="text-muted-foreground text-sm">No certifications added yet.</p>
          ) : (
            form.certifications.map((item, index) => (
              <div
                key={index}
                className="grid gap-3 sm:grid-cols-[1fr_1fr_140px_auto] sm:items-end"
              >
                <Field label="Name" error={fieldErrors[`certifications.${index}.name`]}>
                  <Input
                    value={item.name}
                    onChange={(event) =>
                      setList(
                        "certifications",
                        updateAt(form.certifications, index, {
                          name: event.target.value,
                        }),
                      )
                    }
                  />
                </Field>
                <Field label="Issuer">
                  <Input
                    value={item.issuer ?? ""}
                    onChange={(event) =>
                      setList(
                        "certifications",
                        updateAt(form.certifications, index, {
                          issuer: event.target.value,
                        }),
                      )
                    }
                  />
                </Field>
                <Field label="Date">
                  <Input
                    value={item.date ?? ""}
                    placeholder="2023"
                    onChange={(event) =>
                      setList(
                        "certifications",
                        updateAt(form.certifications, index, {
                          date: event.target.value,
                        }),
                      )
                    }
                  />
                </Field>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove certification ${index + 1}`}
                  onClick={() =>
                    setList(
                      "certifications",
                      form.certifications.filter((_, i) => i !== index),
                    )
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Skills</CardTitle>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setList("skills", [...form.skills, { ...emptySkill }])}
          >
            <Plus className="h-4 w-4" /> Add skill
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {form.skills.length === 0 ? (
            <p className="text-muted-foreground text-sm">No skills added yet.</p>
          ) : (
            form.skills.map((item, index) => (
              <div
                key={index}
                className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end"
              >
                <Field label="Skill" error={fieldErrors[`skills.${index}.name`]}>
                  <Input
                    value={item.name}
                    onChange={(event) =>
                      setList(
                        "skills",
                        updateAt(form.skills, index, {
                          name: event.target.value,
                        }),
                      )
                    }
                  />
                </Field>
                <Field label="Category">
                  <Input
                    value={item.category ?? ""}
                    onChange={(event) =>
                      setList(
                        "skills",
                        updateAt(form.skills, index, {
                          category: event.target.value,
                        }),
                      )
                    }
                  />
                </Field>
                <Field label="Level">
                  <Select
                    value={item.level ?? "intermediate"}
                    onValueChange={(value) =>
                      setList(
                        "skills",
                        updateAt(form.skills, index, {
                          level: value as SkillInput["level"],
                        }),
                      )
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="beginner">Beginner</SelectItem>
                      <SelectItem value="intermediate">Intermediate</SelectItem>
                      <SelectItem value="advanced">Advanced</SelectItem>
                      <SelectItem value="expert">Expert</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove skill ${index + 1}`}
                  onClick={() =>
                    setList(
                      "skills",
                      form.skills.filter((_, i) => i !== index),
                    )
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Languages</CardTitle>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setList("languages", [...form.languages, { ...emptyLanguage }])
            }
          >
            <Plus className="h-4 w-4" /> Add language
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {form.languages.length === 0 ? (
            <p className="text-muted-foreground text-sm">No languages added yet.</p>
          ) : (
            form.languages.map((item, index) => (
              <div
                key={index}
                className="grid gap-3 sm:grid-cols-[80px_1fr_1fr_auto] sm:items-end"
              >
                <Field label="Code" error={fieldErrors[`languages.${index}.code`]}>
                  <Input
                    value={item.code}
                    maxLength={5}
                    onChange={(event) =>
                      setList(
                        "languages",
                        updateAt(form.languages, index, {
                          code: event.target.value,
                        }),
                      )
                    }
                  />
                </Field>
                <Field label="Language" error={fieldErrors[`languages.${index}.name`]}>
                  <Input
                    value={item.name}
                    onChange={(event) =>
                      setList(
                        "languages",
                        updateAt(form.languages, index, {
                          name: event.target.value,
                        }),
                      )
                    }
                  />
                </Field>
                <Field label="Proficiency">
                  <Select
                    value={item.proficiency}
                    onValueChange={(value) =>
                      setList(
                        "languages",
                        updateAt(form.languages, index, {
                          proficiency: value as LanguageInput["proficiency"],
                        }),
                      )
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="native">Native</SelectItem>
                      <SelectItem value="fluent">Fluent</SelectItem>
                      <SelectItem value="professional">Professional</SelectItem>
                      <SelectItem value="conversational">Conversational</SelectItem>
                      <SelectItem value="basic">Basic</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove language ${index + 1}`}
                  onClick={() =>
                    setList(
                      "languages",
                      form.languages.filter((_, i) => i !== index),
                    )
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Work authorisation</CardTitle>
          {form.workAuthorization ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => patch({ workAuthorization: undefined })}
            >
              Remove
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => patch({ workAuthorization: { ...emptyWorkAuthorization } })}
            >
              <Plus className="h-4 w-4" /> Add work authorisation
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {form.workAuthorization ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Country code"
                error={fieldErrors["workAuthorization.countryCode"]}
              >
                <Input
                  value={form.workAuthorization.countryCode}
                  maxLength={2}
                  placeholder="SE"
                  onChange={(event) =>
                    patchWorkAuthorization({
                      countryCode: event.target.value.toUpperCase(),
                    })
                  }
                />
              </Field>
              <Field label="Status" error={fieldErrors["workAuthorization.status"]}>
                <Select
                  value={form.workAuthorization.status || ""}
                  onValueChange={(value) =>
                    patchWorkAuthorization({
                      status: value as WorkAuthorizationInput["status"],
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="citizen">Citizen</SelectItem>
                    <SelectItem value="permanent_resident">Permanent resident</SelectItem>
                    <SelectItem value="work_permit">Work permit</SelectItem>
                    <SelectItem value="student_visa">Student visa</SelectItem>
                    <SelectItem value="requires_sponsorship">
                      Requires sponsorship
                    </SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <div className="sm:col-span-2">
                <Field
                  label="Permit details"
                  error={fieldErrors["workAuthorization.permitDetails"]}
                >
                  <Textarea
                    rows={2}
                    value={form.workAuthorization.permitDetails ?? ""}
                    placeholder="Optional permit type, expiry, or notes"
                    onChange={(event) =>
                      patchWorkAuthorization({ permitDetails: event.target.value })
                    }
                  />
                </Field>
              </div>
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input
                  type="checkbox"
                  checked={form.workAuthorization.needsSponsorship}
                  onChange={(event) =>
                    patchWorkAuthorization({ needsSponsorship: event.target.checked })
                  }
                />
                Requires employer sponsorship
              </label>
            </div>
          ) : (
            <p className="text-muted-foreground text-sm">
              No work authorisation recorded. Add it only if you want it used for
              matching.
            </p>
          )}
        </CardContent>
      </Card>

      <div className="flex items-center justify-end gap-3">
        <Button type="submit" disabled={!canSubmit}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {saving ? "Saving…" : "Save profile"}
        </Button>
      </div>
    </form>
  );
}

function updateAt<T>(items: T[], index: number, value: Partial<T>): T[] {
  return items.map((item, i) => (i === index ? { ...item, ...value } : item));
}

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      {children}
      {error ? (
        <p className="text-destructive flex items-center gap-1 text-xs">
          <AlertCircle className="h-3 w-3" aria-hidden="true" /> {error}
        </p>
      ) : null}
    </div>
  );
}
