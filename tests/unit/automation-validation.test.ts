import { describe, expect, it } from "vitest";
import {
  automationPreferencesSchema,
  createScheduleSchema,
  timezoneSchema,
  updateScheduleSchema,
} from "@/lib/validation/automation";

describe("automation validation", () => {
  it("accepts either an existing saved search or a new one", () => {
    const withExisting = createScheduleSchema.parse({
      name: "Daily engineering roles",
      cadence: "daily",
      savedSearchId: "9f5e3fd8-5a2c-4f7e-9f1d-3a6b5f0b8c12",
    });
    expect(withExisting.submissionMode).toBe("off");

    const withNew = createScheduleSchema.parse({
      name: "Weekly engineering roles",
      cadence: "weekly",
      dayOfWeek: 1,
      savedSearch: {
        name: "Engineer",
        filters: { keywords: "engineer", status: "active", limit: 20, offset: 0 },
        sourceIds: [],
        enabled: true,
      },
    });
    expect(withNew.savedSearch?.filters.keywords).toBe("engineer");
  });

  it("requires one saved search source, never both", () => {
    expect(() =>
      createScheduleSchema.parse({
        name: "Bad",
        cadence: "daily",
        savedSearchId: "9f5e3fd8-5a2c-4f7e-9f1d-3a6b5f0b8c12",
        savedSearch: {
          name: "Engineer",
          filters: { status: "active", limit: 20, offset: 0 },
          sourceIds: [],
          enabled: true,
        },
      }),
    ).toThrow();
  });

  it("requires weekday and month day for the relevant cadences", () => {
    expect(() =>
      createScheduleSchema.parse({
        name: "Bad weekly",
        cadence: "weekly",
        savedSearchId: "9f5e3fd8-5a2c-4f7e-9f1d-3a6b5f0b8c12",
      }),
    ).toThrow(/dayOfWeek/i);
    expect(() =>
      createScheduleSchema.parse({
        name: "Bad monthly",
        cadence: "monthly",
        savedSearchId: "9f5e3fd8-5a2c-4f7e-9f1d-3a6b5f0b8c12",
      }),
    ).toThrow(/dayOfMonth/i);
  });

  it("allows partial updates without requiring cadence-specific fields", () => {
    expect(() => updateScheduleSchema.parse({ paused: true })).not.toThrow();
  });

  it("validates timezones and bounded automation preferences", () => {
    expect(timezoneSchema.parse("Europe/Stockholm")).toBe("Europe/Stockholm");
    expect(() => timezoneSchema.parse("Not/AZone")).toThrow();
    expect(() =>
      automationPreferencesSchema.parse({
        enabled: true,
        timezone: "UTC",
        maxJobsPerRun: 500,
        maxDraftsPerRun: 5,
      }),
    ).toThrow();
  });

  it("never allows direct submission from automation", () => {
    expect(() =>
      createScheduleSchema.parse({
        name: "Direct submit",
        cadence: "daily",
        savedSearchId: "9f5e3fd8-5a2c-4f7e-9f1d-3a6b5f0b8c12",
        submissionMode: "authorized_api",
      }),
    ).toThrow();
  });
});
