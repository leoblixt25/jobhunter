import { z } from "zod";
import { jobSearchFiltersSchema } from "@/lib/jobs/types";

export const automationCadences = ["hourly", "daily", "weekly", "monthly"] as const;
export type AutomationCadence = (typeof automationCadences)[number];

export const automationTaskTypes = [
  "discovery",
  "normalisation",
  "dedupe",
  "matching",
  "generation",
  "qa",
  "eligibility",
  "preparation",
  "submission",
] as const;
export type AutomationTaskType = (typeof automationTaskTypes)[number];

const timeOfDaySchema = z
  .string()
  .regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, "Use HH:MM in 24-hour time");

export const timezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, "Use a valid IANA timezone (for example, Europe/Stockholm)");

export const savedSearchInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  filters: jobSearchFiltersSchema,
  sourceIds: z.array(z.string().uuid()).max(20).default([]),
  enabled: z.boolean().default(true),
});
export type SavedSearchInput = z.infer<typeof savedSearchInputSchema>;

const scheduleFields = {
  name: z.string().trim().min(1).max(120),
  cadence: z.enum(automationCadences),
  timeOfDay: timeOfDaySchema.default("09:00"),
  dayOfWeek: z.number().int().min(0).max(6).optional(),
  dayOfMonth: z.number().int().min(1).max(31).optional(),
  timezone: timezoneSchema.default("UTC"),
  paused: z.boolean().default(false),
  matchThreshold: z.number().int().min(0).max(100).default(65),
  autoPrepare: z.boolean().default(false),
  // Direct submission is never enabled by automation. Assisted mode only prepares a
  // user-visible package; the user still confirms and submits it.
  submissionMode: z.enum(["off", "assisted"]).default("off"),
};

export const createScheduleSchema = z
  .object({
    ...scheduleFields,
    savedSearchId: z.string().uuid().optional(),
    savedSearch: savedSearchInputSchema.optional(),
  })
  .refine((value) => Boolean(value.savedSearchId) !== Boolean(value.savedSearch), {
    message: "Provide either savedSearchId or savedSearch, not both.",
    path: ["savedSearchId"],
  })
  .refine((value) => value.cadence !== "weekly" || value.dayOfWeek !== undefined, {
    message: "Weekly schedules require dayOfWeek.",
    path: ["dayOfWeek"],
  })
  .refine((value) => value.cadence !== "monthly" || value.dayOfMonth !== undefined, {
    message: "Monthly schedules require dayOfMonth.",
    path: ["dayOfMonth"],
  });
export type CreateScheduleInput = z.infer<typeof createScheduleSchema>;

export const updateScheduleSchema = z
  .object(scheduleFields)
  .partial()
  .refine(
    (value) =>
      !("cadence" in value) ||
      value.cadence !== "weekly" ||
      value.dayOfWeek !== undefined,
    { message: "Weekly schedules require dayOfWeek.", path: ["dayOfWeek"] },
  )
  .refine(
    (value) =>
      !("cadence" in value) ||
      value.cadence !== "monthly" ||
      value.dayOfMonth !== undefined,
    { message: "Monthly schedules require dayOfMonth.", path: ["dayOfMonth"] },
  );
export type UpdateScheduleInput = z.infer<typeof updateScheduleSchema>;

export const runScheduleSchema = z.object({
  scheduledFor: z.string().datetime().optional(),
});

export const dispatchSchema = z.object({
  maxRuns: z.number().int().min(1).max(50).optional(),
  maxTasks: z.number().int().min(1).max(200).optional(),
});
export type DispatchInput = z.infer<typeof dispatchSchema>;

export const automationPreferencesSchema = z.object({
  enabled: z.boolean(),
  timezone: timezoneSchema,
  maxJobsPerRun: z.number().int().min(1).max(200),
  maxDraftsPerRun: z.number().int().min(0).max(50),
});
export type AutomationPreferencesInput = z.infer<typeof automationPreferencesSchema>;
