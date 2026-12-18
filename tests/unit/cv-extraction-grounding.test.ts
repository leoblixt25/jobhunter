import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { cvExtractionSchema, type ExtractedValue } from "@/lib/ai/cv-extraction-schema";
import { factsFromExtraction, isGrounded } from "@/lib/career/facts";

const sourceText = readFileSync(
  resolve(process.cwd(), "tests/fixtures/sample-cv.txt"),
  "utf8",
);

function value(text: string, evidence = text, confidence = 0.95): ExtractedValue {
  return { value: text, evidence, confidence };
}

const extraction = cvExtractionSchema.parse({
  personalInformation: {
    fullName: value("Alex Candidate"),
    email: value("alex.candidate@example.com"),
    phone: value("+46 70 123 45 67"),
    location: value("Stockholm, Sweden"),
    portfolioUrl: value("https://invented.example.com", "https://invented.example.com"),
  },
  professionalSummary: value(
    "Backend engineer with five years of experience building reliable services.",
  ),
  employment: [
    {
      company: value("Northstar Systems"),
      title: value("Senior Backend Engineer"),
      startDate: value("2022"),
      endDate: value("Present"),
      responsibilities: [
        value(
          "Designed payment reconciliation services used by internal finance teams.",
          "Designed payment reconciliation services used by internal finance teams.",
        ),
      ],
      achievements: [
        value(
          "Improved API response times by 35 percent through query optimisation.",
          "Improved API response times by 35 percent through query optimisation.",
        ),
      ],
    },
  ],
  skills: [value("TypeScript"), value("Kubernetes")],
  education: [{ institution: value("KTH Royal Institute of Technology") }],
  certifications: [{ name: value("AWS Certified Developer") }],
  languages: [{ name: value("English"), proficiency: value("Fluent") }],
  toolsAndTechnologies: [value("PostgreSQL")],
  missingInformation: ["Portfolio URL"],
});

describe("CV extraction grounding", () => {
  it("keeps values whose evidence appears in the source CV", () => {
    expect(isGrounded(extraction.personalInformation.fullName!, sourceText)).toBe(true);
    const result = factsFromExtraction(extraction, sourceText);
    const descriptions = result.facts.map((fact) => fact.description);

    expect(descriptions).toContain("Alex Candidate");
    expect(descriptions).toContain("TypeScript");
    expect(descriptions).toContain("AWS Certified Developer");
    expect(descriptions).toContain("PostgreSQL");
  });

  it("drops fabricated and placeholder values", () => {
    const result = factsFromExtraction(extraction, sourceText);
    const descriptions = result.facts.map((fact) => fact.description);

    expect(descriptions).not.toContain("Kubernetes");
    expect(descriptions).not.toContain("https://invented.example.com");
    expect(result.rejectedUngrounded).toBeGreaterThanOrEqual(2);
  });

  it("stores evidence, category, confidence, and a stable dedupe key on every fact", () => {
    const result = factsFromExtraction(extraction, sourceText);
    for (const fact of result.facts) {
      expect(fact.category).toBeTruthy();
      expect(fact.description.length).toBeGreaterThan(0);
      expect(fact.extractionConfidence).toBeGreaterThan(0);
      expect(fact.attributes.evidence).toBeTruthy();
      expect(fact.dedupeKey).toMatch(/^[a-f0-9]{64}$/);
    }
    const keys = result.facts.map((fact) => fact.dedupeKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("reports information missing from the CV", () => {
    expect(factsFromExtraction(extraction, sourceText).missingInformation).toEqual([
      "Portfolio URL",
    ]);
  });

  it("rejects evidence that is only similar but not present", () => {
    expect(
      isGrounded(value("Senior Engineer", "Senior Backend Engineer"), sourceText),
    ).toBe(false);
  });
});
