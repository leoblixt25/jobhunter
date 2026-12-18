import { describe, expect, it } from "vitest";
import {
  detectEmploymentType,
  detectRemoteStatus,
  extractSectionBullets,
  htmlToText,
  makeJobDedupeKey,
  parseDate,
  parseSalary,
  toUniqueStrings,
} from "@/lib/jobs/normalise";

describe("job normalisation helpers", () => {
  it("converts HTML to text without keeping markup", () => {
    const text = htmlToText(
      "<p>We build <strong>APIs</strong>.</p><ul><li>Own services</li><li>Ship code</li></ul>",
    );
    expect(text).toContain("We build APIs.");
    expect(text).toContain("Own services");
    expect(text).not.toContain("<strong>");
  });

  it("extracts responsibilities and requirement bullets from labelled sections", () => {
    const sections = extractSectionBullets(
      [
        "About us",
        "We build products.",
        "Responsibilities",
        "- Design services",
        "- Review code",
        "Requirements",
        "- TypeScript experience",
        "Nice to have",
        "- GraphQL",
      ].join("\n"),
    );
    expect(sections.responsibilities).toEqual(["Design services", "Review code"]);
    expect(sections.required).toEqual(["TypeScript experience"]);
    expect(sections.preferred).toEqual(["GraphQL"]);
  });

  it("detects work mode, employment type, salary, and dates from source values", () => {
    expect(detectRemoteStatus("Hybrid work from our Stockholm office")).toBe("hybrid");
    expect(detectRemoteStatus("Fully remote role")).toBe("remote");
    expect(detectEmploymentType("Full-time, permanent")).toBe("full_time");
    const salary = parseSalary("$120,000 - $150,000 per year");
    expect(salary).toMatchObject({
      min: 120000,
      max: 150000,
      currency: "USD",
      period: "year",
    });
    expect(parseDate(1_700_000_000_000)).toBe(new Date(1_700_000_000_000).toISOString());
    expect(parseDate("not a date")).toBeNull();
  });

  it("keeps dedupe keys stable and distinguishes different sources", () => {
    const first = makeJobDedupeKey(
      "123",
      "https://boards.example/jobs/123?utm=1",
      "source-a",
    );
    const second = makeJobDedupeKey(
      "123",
      "https://boards.example/jobs/123?utm=2",
      "source-a",
    );
    const other = makeJobDedupeKey("123", "https://boards.example/jobs/123", "source-b");
    expect(first).toBe(second);
    expect(first).not.toBe(other);
    expect(first).toHaveLength(64);
  });

  it("deduplicates skill lists case-insensitively", () => {
    expect(toUniqueStrings(["TypeScript", "typescript", " Node.js ", ""])).toEqual([
      "TypeScript",
      "Node.js",
    ]);
  });
});
