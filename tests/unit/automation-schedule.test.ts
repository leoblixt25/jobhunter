import { describe, expect, it } from "vitest";
import { nextRunAt, parseTimeOfDay } from "@/lib/automation/schedule";

describe("automation schedule timing", () => {
  it("validates and parses 24-hour times", () => {
    expect(parseTimeOfDay("09:30")).toEqual({ hour: 9, minute: 30 });
    expect(parseTimeOfDay("23:59")).toEqual({ hour: 23, minute: 59 });
    expect(() => parseTimeOfDay("24:00")).toThrow(/invalid time/i);
    expect(() => parseTimeOfDay("09:60")).toThrow(/invalid time/i);
  });

  it("schedules the next daily run in UTC", () => {
    const next = nextRunAt(
      { cadence: "daily", timeOfDay: "09:00", timezone: "UTC" },
      new Date("2026-12-21T10:00:00.000Z"),
    );
    expect(next.toISOString()).toBe("2026-12-22T09:00:00.000Z");
  });

  it("schedules the next hourly run exactly on the hour", () => {
    const next = nextRunAt(
      { cadence: "hourly", timeOfDay: "00:00", timezone: "UTC" },
      new Date("2026-12-21T10:15:30.000Z"),
    );
    expect(next.toISOString()).toBe("2026-12-21T11:00:00.000Z");
  });

  it("respects the timezone for daily runs", () => {
    const next = nextRunAt(
      {
        cadence: "daily",
        timeOfDay: "09:00",
        timezone: "Europe/Stockholm",
      },
      new Date("2026-12-21T08:30:00.000Z"),
    );
    // Stockholm is UTC+1 in December; 09:00 local already passed (09:30 local).
    expect(next.toISOString()).toBe("2026-12-22T08:00:00.000Z");
  });

  it("schedules weekly runs on the requested local weekday", () => {
    const next = nextRunAt(
      {
        cadence: "weekly",
        timeOfDay: "10:00",
        dayOfWeek: 1,
        timezone: "UTC",
      },
      new Date("2026-12-21T12:00:00.000Z"),
    );
    expect(next.toISOString()).toBe("2026-12-28T10:00:00.000Z");
  });

  it("schedules monthly runs and skips invalid days", () => {
    const next = nextRunAt(
      {
        cadence: "monthly",
        timeOfDay: "12:00",
        dayOfMonth: 31,
        timezone: "UTC",
      },
      new Date("2026-01-31T13:00:00.000Z"),
    );
    expect(next.toISOString()).toBe("2026-03-31T12:00:00.000Z");
  });

  it("rejects invalid timezones", () => {
    expect(() =>
      nextRunAt(
        { cadence: "daily", timeOfDay: "09:00", timezone: "Not/AZone" },
        new Date(),
      ),
    ).toThrow(/timezone/i);
  });
});
