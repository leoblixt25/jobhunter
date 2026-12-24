import "server-only";

import {
  appendAuditEvent,
  getGlobalRow,
  getRow,
  listRows,
  newId,
  nowIso,
  patchGlobalRow,
  saveGlobalRow,
  saveRow,
  withTransaction,
  type Row,
} from "@/lib/db/firestore";
import { AppError } from "@/lib/errors";
import { matchConfigSchema } from "@/lib/validation/profile";
import type {
  EmploymentInput,
  JobPreferencesInput,
  LanguageInput,
  ProfileInput,
  SkillInput,
} from "@/lib/validation/profile";

export type UserRecord = {
  id: string;
  firebaseUid: string;
  email: string;
  displayName: string | null;
  photoUrl: string | null;
};

export type ProfileRecord = ProfileInput & {
  id: string;
  userId: string;
  completenessScore: number;
};

export type PreferencesRecord = JobPreferencesInput & {
  id: string;
  userId: string;
  onboardingCompletedAt: Date | null;
};

function asString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function asJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

function assertOwnership(rowUserId: unknown, userId: string): void {
  if (asString(rowUserId) !== userId) {
    throw new AppError("FORBIDDEN", "You do not have access to this resource.");
  }
}

function toUserRecord(row: Row): UserRecord {
  return {
    id: String(row.id),
    firebaseUid: String(row.firebase_uid ?? row.id),
    email: String(row.email),
    displayName: asString(row.display_name),
    photoUrl: asString(row.photo_url),
  };
}

function toProfileInput(row: Row): ProfileInput {
  return {
    headline: asString(row.headline) ?? undefined,
    summary: asString(row.summary) ?? undefined,
    phone: asString(row.phone) ?? undefined,
    locationText: asString(row.location_text) ?? undefined,
    countryCode: asString(row.country_code) ?? undefined,
    linkedinUrl: asString(row.linkedin_url) ?? undefined,
    portfolioUrl: asString(row.portfolio_url) ?? undefined,
    workExperience: [],
    education: [],
    certifications: [],
    skills: [],
    languages: [],
    workAuthorization: asJson(row.work_authorization, undefined),
  };
}

function toPreferencesInput(row: Row): JobPreferencesInput {
  return {
    desiredTitles: asJson<string[]>(row.desired_titles, []),
    desiredLocations: asJson<string[]>(row.desired_locations, []),
    remoteMode: (asString(row.remote_mode) as JobPreferencesInput["remoteMode"]) ?? "any",
    employmentTypes: asJson<JobPreferencesInput["employmentTypes"]>(
      row.employment_types,
      [],
    ),
    salaryMin:
      row.salary_min === null || row.salary_min === undefined
        ? null
        : Number(row.salary_min),
    salaryMax:
      row.salary_max === null || row.salary_max === undefined
        ? null
        : Number(row.salary_max),
    salaryCurrency: asString(row.salary_currency),
    excludedCompanies: asJson<string[]>(row.excluded_companies, []),
    excludedKeywords: asJson<string[]>(row.excluded_keywords, []),
    matching:
      matchConfigSchema.safeParse(asJson<unknown>(row.matching_config, {})).data ??
      matchConfigSchema.parse({}),
  };
}

export async function upsertUser(input: {
  firebaseUid: string;
  email: string;
  displayName: string | null;
  photoUrl: string | null;
}): Promise<UserRecord> {
  const existing = await getGlobalRow("users", input.firebaseUid);
  const row = await saveGlobalRow("users", input.firebaseUid, {
    ...(existing ?? {}),
    firebase_uid: input.firebaseUid,
    email: input.email.toLowerCase(),
    display_name: input.displayName,
    photo_url: input.photoUrl,
    status: existing?.status ?? "active",
    deleted_at: existing?.deleted_at ?? null,
  });
  return toUserRecord(row);
}

export async function ensureProfileRecords(userId: string): Promise<void> {
  if (!(await getRow(userId, "profile", userId))) {
    await saveRow(userId, "profile", userId, {
      user_id: userId,
      completeness_score: 0,
    });
  }
  if (!(await getRow(userId, "preferences", userId))) {
    await saveRow(userId, "preferences", userId, {
      user_id: userId,
      desired_titles: [],
      desired_locations: [],
      remote_mode: "any",
      employment_types: [],
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      excluded_companies: [],
      excluded_keywords: [],
      matching_config: matchConfigSchema.parse({}),
      onboarding_completed_at: null,
    });
  }
}

export async function getUserByFirebaseUid(
  firebaseUid: string,
): Promise<UserRecord | null> {
  const row = await getGlobalRow("users", firebaseUid);
  if (!row || row.deleted_at || row.status === "deleted") return null;
  return toUserRecord(row);
}

export async function getProfile(userId: string): Promise<ProfileRecord> {
  const row = await getRow(userId, "profile", userId);
  if (!row) throw new AppError("NOT_FOUND", "Profile not found.");
  assertOwnership(row.user_id, userId);

  const [employments, educations, certifications, skills, languages] = await Promise.all([
    listRows(userId, "employments", { orderBy: "created_at" }),
    listRows(userId, "educations", { orderBy: "created_at" }),
    listRows(userId, "certifications", { orderBy: "created_at" }),
    listRows(userId, "skills", { orderBy: "created_at" }),
    listRows(userId, "languages", { orderBy: "created_at" }),
  ]);

  return {
    ...toProfileInput(row),
    id: String(row.id),
    userId,
    completenessScore: Number(row.completeness_score ?? 0),
    workExperience: employments.map((item) => ({
      id: String(item.id),
      company: String(item.company),
      title: String(item.title),
      employmentType: asString(item.employment_type) as EmploymentInput["employmentType"],
      startDate: asString(item.start_date) ?? undefined,
      endDate: asString(item.end_date) ?? undefined,
      isCurrent: Boolean(item.is_current),
      location: asString(item.location) ?? undefined,
      description: asString(item.description) ?? undefined,
      achievements: asJson<string[]>(item.achievements, []),
    })),
    education: educations.map((item) => ({
      id: String(item.id),
      institution: String(item.institution),
      degree: String(item.degree),
      fieldOfStudy: asString(item.field_of_study) ?? undefined,
      startDate: asString(item.start_date) ?? undefined,
      endDate: asString(item.end_date) ?? undefined,
      isCurrent: Boolean(item.is_current),
      description: asString(item.description) ?? undefined,
    })),
    certifications: certifications.map((item) => ({
      id: String(item.id),
      name: String(item.name),
      issuer: asString(item.issuer) ?? undefined,
      date: asString(item.date) ?? undefined,
    })),
    skills: skills.map((item) => ({
      name: String(item.name),
      category: asString(item.category) ?? undefined,
      level: asString(item.level) as SkillInput["level"],
    })),
    languages: languages.map((item) => ({
      code: String(item.code),
      name: String(item.name),
      proficiency: String(item.proficiency) as LanguageInput["proficiency"],
    })),
  };
}

export async function saveProfile(
  userId: string,
  input: ProfileInput,
  completenessScore: number,
): Promise<ProfileRecord> {
  await withTransaction(async (tx) => {
    const profile = await tx.get(userId, "profile", userId);
    assertOwnership(profile?.user_id, userId);

    tx.set(userId, "profile", userId, {
      ...(profile ?? {}),
      user_id: userId,
      headline: input.headline || null,
      summary: input.summary || null,
      phone: input.phone || null,
      location_text: input.locationText || null,
      country_code: input.countryCode || null,
      linkedin_url: input.linkedinUrl || null,
      portfolio_url: input.portfolioUrl || null,
      work_authorization: input.workAuthorization ?? null,
      completeness_score: completenessScore,
    });

    for (const collection of [
      "employments",
      "educations",
      "certifications",
      "skills",
      "languages",
    ] as const) {
      for (const existing of await tx.list(userId, collection)) {
        tx.delete(userId, collection, String(existing.id));
      }
    }

    for (const item of input.workExperience) {
      tx.set(userId, "employments", newId(), {
        user_id: userId,
        company: item.company,
        title: item.title,
        employment_type: item.employmentType ?? null,
        start_date: item.startDate || null,
        end_date: item.endDate || null,
        is_current: item.isCurrent,
        location: item.location || null,
        description: item.description || null,
        achievements: item.achievements,
      });
    }

    for (const item of input.education) {
      tx.set(userId, "educations", newId(), {
        user_id: userId,
        institution: item.institution,
        degree: item.degree,
        field_of_study: item.fieldOfStudy || null,
        start_date: item.startDate || null,
        end_date: item.endDate || null,
        is_current: item.isCurrent,
        description: item.description || null,
      });
    }

    for (const item of input.certifications) {
      tx.set(userId, "certifications", newId(), {
        user_id: userId,
        name: item.name,
        issuer: item.issuer || null,
        date: item.date || null,
      });
    }

    for (const item of input.skills) {
      tx.set(userId, "skills", newId(), {
        user_id: userId,
        name: item.name,
        category: item.category || null,
        level: item.level ?? null,
      });
    }

    for (const item of input.languages) {
      tx.set(userId, "languages", newId(), {
        user_id: userId,
        code: item.code.toUpperCase(),
        name: item.name,
        proficiency: item.proficiency,
      });
    }

    tx.logAudit(userId, "profile.updated", "profile", { completenessScore });
  });

  return getProfile(userId);
}

export async function getPreferences(userId: string): Promise<PreferencesRecord> {
  const row = await getRow(userId, "preferences", userId);
  if (!row) throw new AppError("NOT_FOUND", "Preferences not found.");
  assertOwnership(row.user_id, userId);

  return {
    ...toPreferencesInput(row),
    id: String(row.id),
    userId,
    onboardingCompletedAt: row.onboarding_completed_at
      ? new Date(String(row.onboarding_completed_at))
      : null,
  };
}

export async function savePreferences(
  userId: string,
  input: JobPreferencesInput,
  completeOnboarding = false,
): Promise<PreferencesRecord> {
  const existing = await getRow(userId, "preferences", userId);
  assertOwnership(existing?.user_id, userId);

  const row = await saveRow(userId, "preferences", userId, {
    ...(existing ?? {}),
    user_id: userId,
    desired_titles: input.desiredTitles,
    desired_locations: input.desiredLocations,
    remote_mode: input.remoteMode,
    employment_types: input.employmentTypes,
    salary_min: input.salaryMin ?? null,
    salary_max: input.salaryMax ?? null,
    salary_currency: input.salaryCurrency || null,
    excluded_companies: input.excludedCompanies,
    excluded_keywords: input.excludedKeywords,
    matching_config: input.matching ?? matchConfigSchema.parse({}),
    onboarding_completed_at:
      completeOnboarding || existing?.onboarding_completed_at
        ? String(existing?.onboarding_completed_at ?? nowIso())
        : null,
  });

  await appendAuditEvent(userId, "preferences.updated", "user_preferences", {
    completeOnboarding,
  });

  return {
    ...toPreferencesInput(row),
    id: String(row.id),
    userId,
    onboardingCompletedAt: row.onboarding_completed_at
      ? new Date(String(row.onboarding_completed_at))
      : null,
  };
}

export async function clearProfileData(userId: string): Promise<void> {
  await withTransaction(async (tx) => {
    const profile = await tx.get(userId, "profile", userId);
    assertOwnership(profile?.user_id, userId);

    tx.set(userId, "profile", userId, {
      ...(profile ?? {}),
      user_id: userId,
      headline: null,
      summary: null,
      phone: null,
      location_text: null,
      country_code: null,
      linkedin_url: null,
      portfolio_url: null,
      work_authorization: null,
      completeness_score: 0,
    });

    for (const collection of [
      "employments",
      "educations",
      "certifications",
      "skills",
      "languages",
    ] as const) {
      for (const existing of await tx.list(userId, collection)) {
        tx.delete(userId, collection, String(existing.id));
      }
    }

    tx.logAudit(userId, "profile.cleared", "profile");
  });
}

export async function markAccountDeleted(firebaseUid: string): Promise<void> {
  await patchGlobalRow("users", firebaseUid, {
    status: "deleted",
    deleted_at: nowIso(),
  });
}
