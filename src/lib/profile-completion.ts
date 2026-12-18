import type { JobPreferencesInput, ProfileInput } from "@/lib/validation/profile";

export type CompletionResult = {
  score: number;
  completed: string[];
  missing: string[];
};

const hasText = (value: string | undefined | null): boolean =>
  typeof value === "string" && value.trim().length > 0;

export function calculateProfileCompletion(
  profile: ProfileInput,
  preferences?: JobPreferencesInput | null,
): CompletionResult {
  const checks: Array<[string, boolean]> = [
    ["Headline", hasText(profile.headline)],
    ["Professional summary", hasText(profile.summary)],
    ["Location", hasText(profile.locationText)],
    ["Work experience", profile.workExperience.length > 0],
    ["Education", profile.education.length > 0],
    ["Certifications", profile.certifications.length > 0],
    ["Skills", profile.skills.length >= 3],
    ["Languages", profile.languages.length > 0],
    ["Work authorisation", Boolean(profile.workAuthorization)],
    ["Job preferences", Boolean(preferences && preferences.desiredTitles.length > 0)],
  ];

  const completed = checks.filter(([, done]) => done).map(([label]) => label);
  const missing = checks.filter(([, done]) => !done).map(([label]) => label);
  const score = Math.round((completed.length / checks.length) * 100);

  return { score, completed, missing };
}
