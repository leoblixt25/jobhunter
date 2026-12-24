import { z } from "zod";

/**
 * Server-side environment variables.
 * Never import this file in client components.
 */
const serverSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  // Firebase Admin (server)
  FIREBASE_PROJECT_ID: z.string().min(1).optional(),
  FIREBASE_CLIENT_EMAIL: z.string().email().optional(),
  FIREBASE_PRIVATE_KEY: z.string().min(1).optional(),
  FIREBASE_STORAGE_BUCKET: z.string().min(1).optional(),

  // Legacy PostgreSQL settings (retained for historical migration scripts only;
  // the application's system of record is Cloud Firestore via Admin credentials).
  DATABASE_URL: z.string().min(1).optional(),
  SQL_CONNECT_INSTANCE: z.string().min(1).optional(),
  SQL_CONNECT_DATABASE: z.string().min(1).optional(),

  // AI (server-only)
  AI_PROVIDER: z.enum(["gemini"]).default("gemini"),
  GEMINI_API_KEY: z.string().min(1).optional(),
  AI_MODEL_EXTRACTION: z.string().min(1).default("gemini-flash-latest"),
  AI_MODEL_GENERATION: z.string().min(1).default("gemini-flash-latest"),
  AI_MODEL_QA: z.string().min(1).default("gemini-flash-latest"),
  AI_GENERATION_MAX_FACTS: z.coerce.number().int().positive().max(200).default(60),
  AI_GENERATION_MAX_SELECTED: z.coerce.number().int().positive().max(50).default(20),
  AI_QA_MAX_FACTS: z.coerce.number().int().positive().max(200).default(40),
  AI_QA_MAX_SELECTED: z.coerce.number().int().positive().max(20).default(6),
  AI_MAX_INPUT_CHARS: z.coerce.number().int().positive().default(200_000),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),

  // Job source connectors (server-only)
  JOB_SOURCE_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  JOB_SOURCE_MIN_INTERVAL_MS: z.coerce.number().int().nonnegative().default(1_000),
  JOB_SOURCE_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  JOB_SOURCE_MAX_EXPIRY_CHECKS: z.coerce.number().int().min(0).max(200).default(25),
  JOB_SOURCE_MAX_PAGES: z.coerce.number().int().min(1).max(20).default(5),

  // Application submission (server-only). No real ATS connector is enabled by default.
  SUBMISSION_PROVIDER: z.enum(["assisted", "mock"]).default("assisted"),
  INTERNAL_TASK_TOKEN: z.string().min(1).optional(),
  SUBMISSION_TIMEOUT_MS: z.coerce.number().int().positive().max(300_000).default(30_000),
  SUBMISSION_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(3),
  SUBMISSION_RETRY_BASE_MS: z.coerce.number().int().positive().max(60_000).default(1_000),
  SUBMISSION_RETRY_MAX_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(600_000)
    .default(60_000),
  SUBMISSION_RATE_LIMIT_PER_USER_PER_HOUR: z.coerce
    .number()
    .int()
    .min(0)
    .max(1_000)
    .default(10),
  SUBMISSION_RATE_LIMIT_PER_PROVIDER_PER_MINUTE: z.coerce
    .number()
    .int()
    .min(0)
    .max(1_000)
    .default(20),

  // Recurring automation. Disabled by default; cloud schedulers call the authenticated dispatcher.
  AUTOMATION_ENABLED: z.enum(["true", "false"]).default("false"),
  AUTOMATION_MAX_RUNS_PER_DISPATCH: z.coerce.number().int().min(1).max(50).default(10),
  AUTOMATION_MAX_TASKS_PER_DISPATCH: z.coerce.number().int().min(1).max(200).default(50),
  AUTOMATION_MAX_JOBS_PER_RUN: z.coerce.number().int().min(1).max(200).default(25),
  AUTOMATION_MAX_DRAFTS_PER_RUN: z.coerce.number().int().min(0).max(50).default(5),
  AUTOMATION_TASK_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(3),
  AUTOMATION_RETRY_BASE_MS: z.coerce.number().int().positive().max(60_000).default(1_000),
  AUTOMATION_RETRY_MAX_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(600_000)
    .default(60_000),
  AUTOMATION_LOCK_TTL_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(3_600_000)
    .default(300_000),

  // Privacy and retention (server-only)
  DATA_RETENTION_DAYS: z.coerce.number().int().min(30).max(3650).default(365),
  AI_RAW_DATA_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),

  // App
  APP_URL: z.string().url().optional(),
});

/**
 * Public environment variables exposed to the browser.
 * Only NEXT_PUBLIC_* values may be listed here.
 */
const clientSchema = z.object({
  NEXT_PUBLIC_APP_NAME: z.string().min(1).default("JobHunter"),
  NEXT_PUBLIC_APP_URL: z.string().url().optional(),
  NEXT_PUBLIC_FIREBASE_API_KEY: z.string().min(1).optional(),
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: z.string().min(1).optional(),
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: z.string().min(1).optional(),
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: z.string().min(1).optional(),
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: z.string().min(1).optional(),
  NEXT_PUBLIC_FIREBASE_APP_ID: z.string().min(1).optional(),
  NEXT_PUBLIC_USE_FIREBASE_EMULATORS: z.enum(["true", "false"]).default("false"),
  NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL: z.string().url().optional(),
  NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST: z.string().optional(),
  NEXT_PUBLIC_STORAGE_EMULATOR_HOST: z.string().optional(),
});

export type ServerEnv = z.infer<typeof serverSchema>;
export type ClientEnv = z.infer<typeof clientSchema>;

function formatIssues(issues: z.ZodIssue[]): string {
  return issues.map((issue) => `- ${issue.path.join(".")}: ${issue.message}`).join("\n");
}

/**
 * Validates server environment variables.
 * Call from server-only modules (route handlers, server components, workers).
 */
export function getServerEnv(): ServerEnv {
  const parsed = serverSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(
      `Invalid server environment variables:\n${formatIssues(parsed.error.issues)}`,
    );
  }
  return parsed.data;
}

/**
 * Validates public environment variables.
 * Safe to reference in client code.
 */
export function getClientEnv(): ClientEnv {
  const parsed = clientSchema.safeParse({
    NEXT_PUBLIC_APP_NAME: process.env.NEXT_PUBLIC_APP_NAME,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_FIREBASE_API_KEY: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID:
      process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    NEXT_PUBLIC_FIREBASE_APP_ID: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    NEXT_PUBLIC_USE_FIREBASE_EMULATORS: process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS,
    NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL:
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL,
    NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST: process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST,
    NEXT_PUBLIC_STORAGE_EMULATOR_HOST: process.env.NEXT_PUBLIC_STORAGE_EMULATOR_HOST,
  });

  if (!parsed.success) {
    throw new Error(
      `Invalid public environment variables:\n${formatIssues(parsed.error.issues)}`,
    );
  }

  return parsed.data;
}
