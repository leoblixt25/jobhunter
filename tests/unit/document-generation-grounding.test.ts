import { describe, expect, it } from "vitest";
import type { FactCategory } from "@/lib/career/fact-schema";
import {
  createGenerationInputHash,
  rankFacts,
  validateGeneratedContent,
  validateSelection,
  type JobGroundingContext,
} from "@/lib/documents/generation/grounding";
import { buildDocumentContent } from "@/lib/documents/generation/templates";
import {
  generatedSectionItemSchema,
  type GeneratedContent,
  type SourceFactSnapshot,
} from "@/lib/validation/document-generation";

const job: JobGroundingContext = {
  title: "Backend Engineer",
  employer: "Northstar Systems",
  description: "Build reliable Node.js services with PostgreSQL.",
  requiredSkills: ["Node.js", "PostgreSQL"],
  preferredSkills: ["TypeScript"],
  responsibilities: ["Design APIs", "Improve reliability"],
};

function fact(
  id: string,
  category: FactCategory,
  description: string,
  field: string | null = null,
): SourceFactSnapshot {
  return {
    id,
    category,
    description,
    evidence: description,
    sourceDocumentName: "verified-cv.txt",
    field,
  };
}

const facts: SourceFactSnapshot[] = [
  fact(
    "11111111-1111-4111-8111-111111111111",
    "professional_summary",
    "Backend engineer with five years of experience building reliable services.",
  ),
  fact("22222222-2222-4222-8222-222222222222", "skill", "Node.js and PostgreSQL"),
  fact(
    "33333333-3333-4333-8333-333333333333",
    "achievement",
    "Reduced API latency by 30%",
  ),
  fact(
    "44444444-4444-4444-8444-444444444444",
    "personal_information",
    "Alex Candidate",
    "fullName",
  ),
];

function clone(content: GeneratedContent): GeneratedContent {
  return JSON.parse(JSON.stringify(content)) as GeneratedContent;
}

describe("document generation grounding", () => {
  it("builds localized documents using exact verified claims and untagged template copy", () => {
    const content = buildDocumentContent({
      artifactType: "cover_letter",
      language: "es",
      templateId: "concise",
      job,
      facts,
      missingInformation: ["Years of experience with TypeScript"],
    });

    const items = content.sections.flatMap((section) => section.items);
    const descriptions = new Set(facts.map((item) => item.description));
    for (const item of items.filter((entry) => entry.kind === "claim")) {
      expect(descriptions.has(item.text)).toBe(true);
      expect(item.factIds).toHaveLength(1);
    }
    for (const item of items.filter((entry) => entry.kind === "template")) {
      expect(item.factIds).toHaveLength(0);
    }
    expect(items.map((item) => item.text)).toContain(
      "Solicitud para Backend Engineer en Northstar Systems.",
    );
    expect(content.missingInformation).toEqual(["Years of experience with TypeScript"]);
  });

  it("rejects rewritten candidate claims in strict mode", () => {
    const content = buildDocumentContent({
      artifactType: "summary",
      language: "en",
      templateId: "standard",
      job,
      facts,
      missingInformation: [],
    });
    const claim = content.sections[0].items[0];
    claim.text = "Improved and expanded verified experience statement";

    expect(() => validateGeneratedContent(content, facts, { strict: true })).toThrow(
      /exact verified fact/i,
    );
  });

  it("flags user edits as requiring re-check instead of silently approving them", () => {
    const baseline = buildDocumentContent({
      artifactType: "cv",
      language: "en",
      templateId: "standard",
      job,
      facts,
      missingInformation: [],
    });
    const edited = clone(baseline);
    edited.sections[0].items[0].text = `${edited.sections[0].items[0].text} (edited)`;

    const result = validateGeneratedContent(edited, facts, { baseline });
    expect(result.unverifiedEdits).toBe(true);
    expect(result.warnings.join(" ")).toMatch(/re-checked/i);
  });

  it("discards unverified model references and only ranks supplied facts", () => {
    const allowed = facts.map((item) => item.id);
    const result = validateSelection(
      {
        selectedFactIds: [allowed[0], "99999999-9999-4999-8999-999999999999", allowed[0]],
        missingInformation: ["Proof of certification"],
        rationale: ["Most relevant"],
      },
      allowed,
    );

    expect(result.selectedFactIds).toEqual([allowed[0]]);
    expect(result.warnings.join(" ")).toMatch(/unverified fact/i);

    const ranked = rankFacts(facts, job, "summary", 2);
    expect(ranked).toHaveLength(2);
    expect(ranked.every((item) => allowed.includes(item.id))).toBe(true);
  });

  it("requires a verified fact reference for every candidate claim", () => {
    expect(() =>
      generatedSectionItemSchema.parse({
        kind: "claim",
        text: "Experienced engineer",
      }),
    ).toThrow(/verified fact/i);

    expect(() =>
      generatedSectionItemSchema.parse({
        kind: "template",
        text: "Application for this role.",
      }),
    ).not.toThrow();
  });

  it("creates stable input hashes for identical verified inputs", () => {
    const input = {
      jobId: "55555555-5555-4555-8555-555555555555",
      artifactType: "cv" as const,
      language: "en",
      templateId: "standard" as const,
      factIds: [facts[2].id, facts[1].id],
      jobUpdatedAt: "2026-01-01T00:00:00.000Z",
      promptVersion: "document-generation-v1",
    };
    expect(createGenerationInputHash(input)).toBe(createGenerationInputHash(input));
    expect(createGenerationInputHash({ ...input, factIds: [facts[1].id] })).not.toBe(
      createGenerationInputHash(input),
    );
  });
});
