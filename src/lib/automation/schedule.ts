import type { AutomationCadence } from "@/lib/validation/automation";

export type ScheduleTiming = {
  cadence: AutomationCadence;
  timeOfDay: string;
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  timezone: string;
};

type LocalParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
};

const WEEKDAYS: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function parseTimeOfDay(value: string): { hour: number; minute: number } {
  const match = /^([01][0-9]|2[0-3]):([0-5][0-9])$/.exec(value);
  if (!match) throw new Error("Invalid time of day. Use HH:MM in 24-hour time.");
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function localParts(date: Date, timeZone: string): LocalParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const values = new Map<string, string>();
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") values.set(part.type, part.value);
  }
  const hour = Number(values.get("hour") ?? "0") % 24;
  return {
    year: Number(values.get("year")),
    month: Number(values.get("month")),
    day: Number(values.get("day")),
    hour,
    minute: Number(values.get("minute") ?? "0"),
    second: Number(values.get("second") ?? "0"),
    weekday: WEEKDAYS[values.get("weekday") ?? "Sun"] ?? 0,
  };
}

function offsetMs(date: Date, timeZone: string): number {
  const parts = localParts(date, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

function zonedTimeToUtc(input: {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  timeZone: string;
}): Date {
  const naive = Date.UTC(
    input.year,
    input.month - 1,
    input.day,
    input.hour,
    input.minute,
    0,
    0,
  );
  let guess = naive;
  for (let index = 0; index < 3; index += 1) {
    guess = naive - offsetMs(new Date(guess), input.timeZone);
  }
  return new Date(guess);
}

/** Moves past DST gaps so the returned instant has the intended wall-clock time. */
function resolveDstGap(candidate: Date, timing: ScheduleTiming): Date {
  const { hour, minute } = parseTimeOfDay(timing.timeOfDay);
  let resolved = candidate;
  for (let index = 0; index < 180; index += 1) {
    const parts = localParts(resolved, timing.timezone);
    if (parts.hour === hour && parts.minute === minute) return resolved;
    resolved = new Date(resolved.getTime() + 60_000);
  }
  return candidate;
}

function nextDaily(
  now: Date,
  timing: ScheduleTiming,
  targetDay?: { year: number; month: number; day: number },
): Date {
  const { hour, minute } = parseTimeOfDay(timing.timeOfDay);
  const current = localParts(now, timing.timezone);
  let year = targetDay?.year ?? current.year;
  let month = targetDay?.month ?? current.month;
  let day = targetDay?.day ?? current.day;

  let cursor = new Date(Date.UTC(year, month - 1, day));
  for (let index = 0; index < 3; index += 1) {
    const candidate = zonedTimeToUtc({
      year,
      month,
      day,
      hour,
      minute,
      timeZone: timing.timezone,
    });
    if (candidate.getTime() > now.getTime()) return resolveDstGap(candidate, timing);
    cursor = new Date(cursor.getTime() + 86_400_000);
    year = cursor.getUTCFullYear();
    month = cursor.getUTCMonth() + 1;
    day = cursor.getUTCDate();
  }
  throw new Error("Could not calculate the next schedule run.");
}

/** Calculates the next future run in UTC, respecting the schedule's IANA timezone. */
export function nextRunAt(timing: ScheduleTiming, now: Date = new Date()): Date {
  if (!isValidTimeZone(timing.timezone)) {
    throw new Error("Invalid IANA timezone.");
  }
  const { hour, minute } = parseTimeOfDay(timing.timeOfDay);

  if (timing.cadence === "hourly") {
    const candidate = new Date(now);
    candidate.setUTCMinutes(0, 0, 0);
    if (candidate.getTime() <= now.getTime())
      candidate.setUTCHours(candidate.getUTCHours() + 1);
    return candidate;
  }

  if (timing.cadence === "monthly") {
    const dayOfMonth = timing.dayOfMonth;
    if (!dayOfMonth) throw new Error("Monthly schedules require a day of month.");
    const current = localParts(now, timing.timezone);
    let year = current.year;
    let month = current.month;
    for (let index = 0; index < 24; index += 1) {
      if (daysInMonth(year, month) >= dayOfMonth) {
        const candidate = zonedTimeToUtc({
          year,
          month,
          day: dayOfMonth,
          hour,
          minute,
          timeZone: timing.timezone,
        });
        const parts = localParts(candidate, timing.timezone);
        if (
          candidate.getTime() > now.getTime() &&
          parts.year === year &&
          parts.month === month &&
          parts.day === dayOfMonth
        ) {
          return resolveDstGap(candidate, timing);
        }
      }
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }
    throw new Error("Could not calculate the next monthly run.");
  }

  if (timing.cadence === "weekly") {
    const dayOfWeek = timing.dayOfWeek;
    if (dayOfWeek === undefined || dayOfWeek === null) {
      throw new Error("Weekly schedules require a day of week.");
    }
    const current = localParts(now, timing.timezone);
    let cursor = new Date(Date.UTC(current.year, current.month - 1, current.day));
    for (let index = 0; index < 8; index += 1) {
      const parts = localParts(cursor, timing.timezone);
      if (parts.weekday === dayOfWeek) {
        const candidate = zonedTimeToUtc({
          year: parts.year,
          month: parts.month,
          day: parts.day,
          hour,
          minute,
          timeZone: timing.timezone,
        });
        if (candidate.getTime() > now.getTime()) {
          return resolveDstGap(candidate, timing);
        }
      }
      cursor = new Date(cursor.getTime() + 86_400_000);
    }
    throw new Error("Could not calculate the next weekly run.");
  }

  return nextDaily(now, timing);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
