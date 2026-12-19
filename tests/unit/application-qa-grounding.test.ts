import { describe, expect, it } from "vitest";
import type { FactCategory } from "@/lib/career/fact-schema";
import {
  classifyQuestion,
  composeAnswer,
  CONFIRMATION_REQUIRED_TEXT,
  detectConflicts,
  detectLegalSignificance,
  NO_VERIFIED_FACT_TEXT,
  questionKey,
  validateAnswerGrounding,
  type AnswerJobContext,
} from "@/lib/applications/qa/grounding";
import type { AnswerContent, QaSourceFact } from "@/lib/validation/application-qa";

const job: AnswerJobContext = {
  title: "Backend Engineer",
  employer: "Northstar Systems",
  description: "Build reliable services with Node.js and PostgreSQL.",
  requiredSkills: ["Node.js", "PostgreSQL"],
  responsibilities: ["Design APIs"],
};

function fact(
  id: string,
  category: FactCategory,
  description: string,
  field: string | null = null,
): QaSourceFact {
  return {
    id,
    category,
    description,
    evidence: description,
    sourceDocumentName: "verified-cv.txt",
    field,
  };
}

const skillFact = fact(
  "11111111-1111-4111-8111-111111111111",
  "skill",
  "Node.js and PostgreSQL",
);
const locationFactA = fact(
  "22222222-2222-4222-8222-222222222222",
  "personal_information",
  "Stockholm, Sweden",
  "location",
);
const locationFactB = fact(
  "33333333-3333-4333-8333-333333333333",
  "personal_information",
  "Berlin, Germany",
  "location",
);

function baseInput(overrides: Partial<Parameters<typeof composeAnswer>[0]> = {}) {
  return {
    question: "Which skills do you have?",
    category: "skills" as const,
    job,
    sources: [skillFact],
    missingFacts: [],
    rationale: [],
    modelConfidence: 0.9,
    needsUserInput: false,
    legalSignificance: false,
    conflicts: [],
    ...overrides,
  };
}

describe("application Q&A grounding", () => {
  it("composes an accurate answer only from exact verified facts", () => {
    const result = composeAnswer(baseInput());

    expect(result.content.text).toContain("Node.js and PostgreSQL");
    expect(result.content.evidenceFactIds).toEqual([skillFact.id]);
    expect(result.status).toBe("draft");
    expect(result.confidence).toBeGreaterThan(0.8);
    expect(() =>
      validateAnswerGrounding(result.content, [skillFact], { strict: true }),
    ).not.toThrow();
  });

  it("flags missing information and returns no confidence when no fact supports the answer", () => {
    const result = composeAnswer(baseInput({ sources: [], category: "experience" }));

    expect(result.content.text).toBe(NO_VERIFIED_FACT_TEXT);
    expect(result.content.evidenceFactIds).toEqual([]);
    expect(result.content.missingFacts.length).toBeGreaterThan(0);
    expect(result.status).toBe("needs_user_input");
    expect(result.confidence).toBe(0);
  });

  it("flags conflicting verified values and lowers confidence", () => {
    const conflicts = detectConflicts([locationFactA, locationFactB]);
    const result = composeAnswer(
      baseInput({
        question: "Where are you based?",
        category: "location",
        sources: [locationFactA, locationFactB],
        conflicts,
      }),
    );

    expect(conflicts.join(" ")).toMatch(/conflicting/i);
    expect(result.status).toBe("needs_user_input");
    expect(result.confidence).toBeLessThanOrEqual(0.45);
    expect(result.warnings.join(" ")).toMatch(/conflicting/i);
  });

  it("does not answer legally significant questions without explicit confirmation", () => {
    const question = "Do you have a criminal record?";
    const result = composeAnswer(
      baseInput({
        question,
        category: "legal",
        legalSignificance: true,
        sources: [skillFact],
      }),
    );

    expect(detectLegalSignificance(question, "legal")).toBe(true);
    expect(result.content.text).toBe(CONFIRMATION_REQUIRED_TEXT);
    expect(result.content.evidenceFactIds).toEqual([]);
    expect(result.content.missingFacts.join(" ")).toMatch(/confirmation/i);
    expect(result.status).toBe("needs_user_input");
  });

  it("uses a stable question key for reusable library entries", () => {
    expect(questionKey("How many years of experience?")).toBe(
      questionKey("  how   many years of experience  "),
    );
    expect(questionKey("Where are you based?")).not.toBe(
      questionKey("How many years of experience?"),
    );
  });

  it("rejects ungrounded answer claims and flags user edits", () => {
    const generated = composeAnswer(baseInput()).content;
    const ungrounded: AnswerContent = {
      ...generated,
      text: "For the Backend Engineer role at Northstar Systems: Ten years of Node.js.",
    };
    expect(() =>
      validateAnswerGrounding(ungrounded, [skillFact], { strict: true }),
    ).toThrow(/exact verified fact/i);

    const edited: AnswerContent = {
      ...generated,
      text: `${generated.text} I excel quickly.`,
    };
    const result = validateAnswerGrounding(edited, [skillFact], { baseline: generated });
    expect(result.unverifiedEdits).toBe(true);
    expect(result.warnings.join(" ")).toMatch(/re-checked/i);
  });

  it("classifies questions into structured categories", () => {
    expect(classifyQuestion("Are you authorised to work in Sweden?")).toBe(
      "work_authorization",
    );
    expect(classifyQuestion("What is your expected salary?")).toBe("salary");
    expect(classifyQuestion("Why are you interested in this role?")).toBe("motivation");
    expect(classifyQuestion("Do you require visa sponsorship?")).toBe(
      "work_authorization",
    );
    expect(classifyQuestion("Describe a project you led.")).toBe("experience");
  });
});
