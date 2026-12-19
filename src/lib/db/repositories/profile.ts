import "server-only";

import { randomUUID } from "node:crypto";
import { query, transaction } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import { matchConfigSchema } from "@/lib/validation/profile";
import type {
  EmploymentInput,
  JobPreferencesInput,
  LanguageInput,
  ProfileInput,
  SkillInput,
} from "@/lib/validation/profile";

type Row = Record<string, unknown>;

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
  const { rows } = await query<Row>(
    `INSERT INTO users (firebase_uid, email, display_name, photo_url)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (firebase_uid) DO UPDATE
       SET email = EXCLUDED.email,
           display_name = EXCLUDED.display_name,
           photo_url = EXCLUDED.photo_url,
           updated_at = now()
     RETURNING id, firebase_uid, email, display_name, photo_url`,
    [input.firebaseUid, input.email, input.displayName, input.photoUrl],
  );

  const row = rows[0];
  return {
    id: String(row.id),
    firebaseUid: String(row.firebase_uid),
    email: String(row.email),
    displayName: asString(row.display_name),
    photoUrl: asString(row.photo_url),
  };
}

export async function ensureProfileRecords(userId: string): Promise<void> {
  await query(
    `INSERT INTO profiles (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
    [userId],
  );
  await query(
    `INSERT INTO user_preferences (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
    [userId],
  );
}

export async function getUserByFirebaseUid(
  firebaseUid: string,
): Promise<UserRecord | null> {
  const { rows } = await query<Row>(
    `SELECT id, firebase_uid, email, display_name, photo_url
     FROM users WHERE firebase_uid = $1 AND deleted_at IS NULL`,
    [firebaseUid],
  );
  if (!rows[0]) return null;
  const row = rows[0];
  return {
    id: String(row.id),
    firebaseUid: String(row.firebase_uid),
    email: String(row.email),
    displayName: asString(row.display_name),
    photoUrl: asString(row.photo_url),
  };
}

export async function getProfile(userId: string): Promise<ProfileRecord> {
  const { rows } = await query<Row>(
    `SELECT id, user_id, headline, summary, phone, location_text, country_code,
            linkedin_url, portfolio_url, work_authorization, completeness_score
     FROM profiles WHERE user_id = $1`,
    [userId],
  );
  const row = rows[0];
  if (!row) throw new AppError("NOT_FOUND", "Profile not found.");
  assertOwnership(row.user_id, userId);

  const [employments, educations, certifications, skills, languages] = await Promise.all([
    query<Row>(
      `SELECT id, company, title, employment_type, start_date, end_date, is_current,
              location, description, achievements
       FROM employments WHERE user_id = $1 ORDER BY created_at ASC`,
      [userId],
    ),
    query<Row>(
      `SELECT id, institution, degree, field_of_study, start_date, end_date,
              is_current, description
       FROM educations WHERE user_id = $1 ORDER BY created_at ASC`,
      [userId],
    ),
    query<Row>(
      `SELECT id, name, category, level FROM skills WHERE user_id = $1 ORDER BY created_at ASC`,
      [userId],
    ),
    query<Row>(
      `SELECT id, name, issuer, date FROM certifications WHERE user_id = $1 ORDER BY created_at ASC`,
      [userId],
    ),
    query<Row>(
      `SELECT id, code, name, proficiency FROM languages WHERE user_id = $1 ORDER BY created_at ASC`,
      [userId],
    ),
  ]);

  return {
    ...toProfileInput(row),
    id: String(row.id),
    userId,
    completenessScore: Number(row.completeness_score ?? 0),
    workExperience: employments.rows.map((item) => ({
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
    education: educations.rows.map((item) => ({
      id: String(item.id),
      institution: String(item.institution),
      degree: String(item.degree),
      fieldOfStudy: asString(item.field_of_study) ?? undefined,
      startDate: asString(item.start_date) ?? undefined,
      endDate: asString(item.end_date) ?? undefined,
      isCurrent: Boolean(item.is_current),
      description: asString(item.description) ?? undefined,
    })),
    certifications: certifications.rows.map((item) => ({
      id: String(item.id),
      name: String(item.name),
      issuer: asString(item.issuer) ?? undefined,
      date: asString(item.date) ?? undefined,
    })),
    skills: skills.rows.map((item) => ({
      name: String(item.name),
      category: asString(item.category) ?? undefined,
      level: asString(item.level) as SkillInput["level"],
    })),
    languages: languages.rows.map((item) => ({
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
  await transaction(async (client) => {
    const profileResult = await client.query<Row>(
      `UPDATE profiles SET
         headline = $2, summary = $3, phone = $4, location_text = $5,
         country_code = $6, linkedin_url = $7, portfolio_url = $8,
         work_authorization = $9::jsonb, completeness_score = $10, updated_at = now()
       WHERE user_id = $1
       RETURNING id, user_id`,
      [
        userId,
        input.headline || null,
        input.summary || null,
        input.phone || null,
        input.locationText || null,
        input.countryCode || null,
        input.linkedinUrl || null,
        input.portfolioUrl || null,
        JSON.stringify(input.workAuthorization ?? null),
        completenessScore,
      ],
    );
    assertOwnership(profileResult.rows[0]?.user_id, userId);

    await client.query(`DELETE FROM employments WHERE user_id = $1`, [userId]);
    for (const item of input.workExperience) {
      await client.query(
        `INSERT INTO employments
           (user_id, company, title, employment_type, start_date, end_date, is_current, location, description, achievements)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
        [
          userId,
          item.company,
          item.title,
          item.employmentType ?? null,
          item.startDate || null,
          item.endDate || null,
          item.isCurrent,
          item.location || null,
          item.description || null,
          JSON.stringify(item.achievements),
        ],
      );
    }

    await client.query(`DELETE FROM educations WHERE user_id = $1`, [userId]);
    for (const item of input.education) {
      await client.query(
        `INSERT INTO educations
           (user_id, institution, degree, field_of_study, start_date, end_date, is_current, description)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          userId,
          item.institution,
          item.degree,
          item.fieldOfStudy || null,
          item.startDate || null,
          item.endDate || null,
          item.isCurrent,
          item.description || null,
        ],
      );
    }

    await client.query(`DELETE FROM certifications WHERE user_id = $1`, [userId]);
    for (const item of input.certifications) {
      await client.query(
        `INSERT INTO certifications (user_id, name, issuer, date) VALUES ($1,$2,$3,$4)`,
        [userId, item.name, item.issuer || null, item.date || null],
      );
    }

    await client.query(`DELETE FROM skills WHERE user_id = $1`, [userId]);
    for (const item of input.skills) {
      await client.query(
        `INSERT INTO skills (user_id, name, category, level) VALUES ($1,$2,$3,$4)`,
        [userId, item.name, item.category || null, item.level ?? null],
      );
    }

    await client.query(`DELETE FROM languages WHERE user_id = $1`, [userId]);
    for (const item of input.languages) {
      await client.query(
        `INSERT INTO languages (user_id, code, name, proficiency) VALUES ($1,$2,$3,$4)`,
        [userId, item.code.toUpperCase(), item.name, item.proficiency],
      );
    }

    await client.query(
      `INSERT INTO audit_events (user_id, event_type, entity_type, payload)
       VALUES ($1, 'profile.updated', 'profile', $2::jsonb)`,
      [userId, JSON.stringify({ completenessScore })],
    );
  });

  return getProfile(userId);
}

export async function getPreferences(userId: string): Promise<PreferencesRecord> {
  const { rows } = await query<Row>(
    `SELECT id, user_id, desired_titles, desired_locations, remote_mode,
            employment_types, salary_min, salary_max, salary_currency,
            excluded_companies, excluded_keywords, matching_config, onboarding_completed_at
     FROM user_preferences WHERE user_id = $1`,
    [userId],
  );
  const row = rows[0];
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
  const { rows } = await query<Row>(
    `UPDATE user_preferences SET
       desired_titles = $2::jsonb, desired_locations = $3::jsonb,
       remote_mode = $4, employment_types = $5::jsonb,
       salary_min = $6, salary_max = $7, salary_currency = $8,
       excluded_companies = $9::jsonb, excluded_keywords = $10::jsonb,
       matching_config = $11::jsonb,
        onboarding_completed_at = CASE WHEN $12 THEN now() ELSE onboarding_completed_at END,
       updated_at = now()
     WHERE user_id = $1
     RETURNING id, user_id, desired_titles, desired_locations, remote_mode,
               employment_types, salary_min, salary_max, salary_currency,
               excluded_companies, excluded_keywords, matching_config, onboarding_completed_at`,
    [
      userId,
      JSON.stringify(input.desiredTitles),
      JSON.stringify(input.desiredLocations),
      input.remoteMode,
      JSON.stringify(input.employmentTypes),
      input.salaryMin ?? null,
      input.salaryMax ?? null,
      input.salaryCurrency || null,
      JSON.stringify(input.excludedCompanies),
      JSON.stringify(input.excludedKeywords),
      JSON.stringify(input.matching ?? matchConfigSchema.parse({})),
      completeOnboarding,
    ],
  );
  const row = rows[0];
  assertOwnership(row?.user_id, userId);

  await query(
    `INSERT INTO audit_events (user_id, event_type, entity_type, payload)
     VALUES ($1, 'preferences.updated', 'user_preferences', $2::jsonb)`,
    [userId, JSON.stringify({ completeOnboarding })],
  );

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
  await transaction(async (client) => {
    const profile = await client.query<Row>(
      `SELECT user_id FROM profiles WHERE user_id = $1`,
      [userId],
    );
    assertOwnership(profile.rows[0]?.user_id, userId);

    await client.query(
      `UPDATE profiles SET headline = NULL, summary = NULL, phone = NULL,
         location_text = NULL, country_code = NULL, linkedin_url = NULL,
         portfolio_url = NULL, work_authorization = NULL,
         completeness_score = 0, updated_at = now()
       WHERE user_id = $1`,
      [userId],
    );
    await client.query(`DELETE FROM employments WHERE user_id = $1`, [userId]);
    await client.query(`DELETE FROM educations WHERE user_id = $1`, [userId]);
    await client.query(`DELETE FROM certifications WHERE user_id = $1`, [userId]);
    await client.query(`DELETE FROM skills WHERE user_id = $1`, [userId]);
    await client.query(`DELETE FROM languages WHERE user_id = $1`, [userId]);

    await client.query(
      `INSERT INTO audit_events (user_id, event_type, entity_type)
       VALUES ($1, 'profile.cleared', 'profile')`,
      [userId],
    );
  });
}

export async function markAccountDeleted(firebaseUid: string): Promise<void> {
  await query(
    `UPDATE users SET status = 'deleted', deleted_at = now(), updated_at = now()
     WHERE firebase_uid = $1`,
    [firebaseUid],
  );
}

export function newId(): string {
  return randomUUID();
}
