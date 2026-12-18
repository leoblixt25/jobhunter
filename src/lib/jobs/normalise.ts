import { createHash } from "node:crypto";
import type { EmploymentType, RemoteStatus } from "./types";

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
  "&#39;": "'",
  "&nbsp;": " ",
  "&mdash;": "—",
  "&ndash;": "–",
};

/** Converts source-provided HTML into plain text. No content is added. */
export function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?(p|div|li|ul|ol|h[1-6]|tr|section|article)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot|apos|nbsp|mdash|ndash|#39);/gi, (entity) => {
      const key = entity.toLowerCase();
      return ENTITIES[key] ?? entity;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCodePoint(Number.parseInt(code, 10)),
    )
    .replace(/[\t ]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const SECTION_PATTERNS = {
  responsibilities:
    /\b(responsibilities|what you(?:'|’)?ll do|your role|duties|key tasks)\b/i,
  required:
    /\b(requirements|qualifications|must have|required skills|you have|what you(?:'|’)?ll bring)\b/i,
  preferred: /\b(preferred|nice to have|bonus|desired skills|good to have)\b/i,
} as const;

export type ExtractedSections = {
  responsibilities: string[];
  required: string[];
  preferred: string[];
};

/** Splits plain-text bullets under common section headings. */
export function extractSectionBullets(text: string): ExtractedSections {
  const result: ExtractedSections = { responsibilities: [], required: [], preferred: [] };
  let current: keyof ExtractedSections | null = null;

  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim();
    if (!line) continue;
    const isHeading = line.length <= 80 && !line.endsWith(".");
    if (isHeading) {
      const match = (
        Object.keys(SECTION_PATTERNS) as Array<keyof ExtractedSections>
      ).find((key) => SECTION_PATTERNS[key].test(line));
      if (match) {
        current = match;
        continue;
      }
      if (
        /^(benefits|about|company|culture|why join|apply|equal opportunity)\b/i.test(line)
      ) {
        current = null;
        continue;
      }
    }
    if (current && line.length <= 400) result[current].push(line);
  }

  return result;
}

export function detectRemoteStatus(text: string): RemoteStatus {
  const value = text.toLowerCase();
  if (/\bhybrid\b/.test(value)) return "hybrid";
  if (/\bremote\b|work from home|\bdistributed team\b|\bwfh\b/.test(value))
    return "remote";
  if (/\bon-?site\b|onsite\b|in[- ]office\b/.test(value)) return "onsite";
  return "unknown";
}

export function detectEmploymentType(text: string): EmploymentType | null {
  const value = text.toLowerCase();
  if (/\binternship\b/.test(value)) return "internship";
  if (/\bpart[- ]time\b/.test(value)) return "part_time";
  if (/\bcontract\b|\bfreelance\b/.test(value)) return "contract";
  if (/\btemporary\b/.test(value)) return "temporary";
  if (/\bfull[- ]time\b/.test(value)) return "full_time";
  return null;
}

export type ParsedSalary = {
  min: number | null;
  max: number | null;
  currency: string | null;
  period: string | null;
  text: string | null;
};

const CURRENCY_SYMBOLS: Record<string, string> = {
  $: "USD",
  "€": "EUR",
  "£": "GBP",
  "¥": "JPY",
  "₹": "INR",
};

/** Reads salary ranges only when the source text provides them. */
export function parseSalary(text: string | null | undefined): ParsedSalary {
  if (!text) return { min: null, max: null, currency: null, period: null, text: null };
  const compact = text.replace(/\u00a0/g, " ").trim();
  const symbol = Object.keys(CURRENCY_SYMBOLS).find((key) => compact.includes(key));
  const codeMatch = compact.match(/\b(USD|EUR|GBP|SEK|NOK|DKK|CHF|CAD|AUD|JPY|INR)\b/i);
  const currency =
    codeMatch?.[1]?.toUpperCase() ?? (symbol ? CURRENCY_SYMBOLS[symbol] : null);
  const number = "\\d[\\d\\s,\\.]*";
  const currencyToken = "[$€£¥₹]?\\s*";
  const range = compact.match(
    new RegExp(`(${number})\\s*(?:-|–|to)\\s*${currencyToken}(${number})`, "i"),
  );
  const single = compact.match(new RegExp(`(${number})`, "i"));
  const toNumber = (value: string | undefined): number | null => {
    if (!value?.trim()) return null;
    const normalised = value.replace(/[\s,]/g, "");
    const parsed = Number(normalised);
    return Number.isFinite(parsed) ? parsed : null;
  };
  const min = toNumber(range?.[1] ?? single?.[1] ?? "");
  const max = toNumber(range?.[2] ?? "");
  const period = /\b(per\s*hour|\/\s*hour|hourly)\b/i.test(compact)
    ? "hour"
    : /\b(per\s*month|\/\s*month|monthly)\b/i.test(compact)
      ? "month"
      : /\b(per\s*year|\/\s*year|annually|annual)\b/i.test(compact)
        ? "year"
        : null;

  return {
    min,
    max: max ?? (range ? min : null),
    currency,
    period,
    text: compact.slice(0, 300),
  };
}

export function parseDate(value: unknown): string | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "number") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function firstText(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

export function toUniqueStrings(values: unknown[], max = 60): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const text = value.trim();
    const key = text.toLowerCase();
    if (!text || key.length < 2 || seen.has(key)) continue;
    seen.add(key);
    result.push(text.slice(0, 2000));
    if (result.length >= max) break;
  }
  return result;
}

export function makeJobDedupeKey(
  sourceIdentifier: string,
  applicationUrl: string,
  sourceId: string,
): string {
  const normalisedUrl = applicationUrl
    .split("?")[0]
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "")
    .toLowerCase();
  return createHash("sha256")
    .update(`${sourceId}|${sourceIdentifier.trim().toLowerCase()}|${normalisedUrl}`)
    .digest("hex");
}

export function normaliseSkills(text: string): string[] {
  const line =
    text.split("\n").find((item) => /skills|technologies|stack/i.test(item)) ?? "";
  const parts = line
    .replace(/^(skills|technologies|tech stack|technical skills)\s*[:\-]?\s*/i, "")
    .split(/[,;|·•]/);
  return toUniqueStrings(parts, 40);
}
