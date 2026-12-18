import { createHash } from "node:crypto";
import type { ExtractedValue, CvExtraction } from "@/lib/ai/cv-extraction-schema";
import type { FactCategory } from "./fact-schema";

export type NewCareerFact = {
  category: FactCategory;
  description: string;
  attributes: Record<string, unknown>;
  extractionConfidence: number;
  dedupeKey: string;
};

export type FactsFromExtraction = {
  facts: NewCareerFact[];
  rejectedUngrounded: number;
  missingInformation: string[];
};

const PLACEHOLDERS =
  /^(n\/?a|none|unknown|not (specified|available|provided)|tbd|null|-+|—+|·+)$/i;

export function normalizeForMatching(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

export function isPlaceholder(value: string): boolean {
  return PLACEHOLDERS.test(value.trim());
}

/**
 * A fact is only accepted when the model supplied an exact evidence quote
 * found in the source text. This blocks fabricated or guessed values.
 */
export function isGrounded(value: ExtractedValue, sourceText: string): boolean {
  const evidence = normalizeForMatching(value.evidence);
  const fact = normalizeForMatching(value.value);
  const text = normalizeForMatching(sourceText);

  if (!evidence || evidence.length < 3 || !text.includes(evidence)) return false;
  if (!fact || fact.length > 2000 || isPlaceholder(fact)) return false;
  return evidence.includes(fact) || text.includes(fact);
}

export function makeDedupeKey(
  category: FactCategory,
  description: string,
  keySuffix = "",
): string {
  return createHash("sha256")
    .update(`${category}|${normalizeForMatching(description)}|${keySuffix}`)
    .digest("hex");
}

export function factsFromExtraction(
  extraction: CvExtraction,
  sourceText: string,
): FactsFromExtraction {
  const facts: NewCareerFact[] = [];
  let rejectedUngrounded = 0;

  function add(
    value: ExtractedValue | null | undefined,
    category: FactCategory,
    attributes: Record<string, unknown>,
    keySuffix = "",
  ): void {
    if (!value) return;
    if (!isGrounded(value, sourceText) || value.confidence < 0 || value.confidence > 1) {
      rejectedUngrounded += 1;
      return;
    }
    const description = value.value.trim();
    facts.push({
      category,
      description,
      attributes: { ...attributes, evidence: value.evidence },
      extractionConfidence: Math.min(1, Math.max(0, value.confidence)),
      dedupeKey: makeDedupeKey(category, description, keySuffix),
    });
  }

  const personal = extraction.personalInformation ?? {};
  for (const field of [
    "fullName",
    "email",
    "phone",
    "location",
    "linkedinUrl",
    "portfolioUrl",
  ] as const) {
    add(personal[field], "personal_information", { field });
  }

  add(extraction.professionalSummary, "professional_summary", { field: "summary" });

  extraction.employment.forEach((role, index) => {
    const roleKey = `role-${index}`;
    add(
      role.company,
      "employment_history",
      { field: "company", roleIndex: index },
      roleKey,
    );
    add(role.title, "job_title", { field: "title", roleIndex: index }, roleKey);
    add(
      role.startDate,
      "employment_history",
      { field: "startDate", roleIndex: index },
      roleKey,
    );
    add(
      role.endDate,
      "employment_history",
      { field: "endDate", roleIndex: index },
      roleKey,
    );
    add(
      role.location,
      "employment_history",
      { field: "location", roleIndex: index },
      roleKey,
    );
    role.responsibilities.forEach((item, itemIndex) =>
      add(
        item,
        "responsibility",
        { field: "responsibilities", roleIndex: index, itemIndex },
        `${roleKey}-responsibility-${itemIndex}`,
      ),
    );
    role.achievements.forEach((item, itemIndex) =>
      add(
        item,
        "achievement",
        { field: "achievements", roleIndex: index, itemIndex },
        `${roleKey}-achievement-${itemIndex}`,
      ),
    );
  });

  extraction.skills.forEach((item, index) =>
    add(item, "skill", { field: "skills", itemIndex: index }, `skill-${index}`),
  );
  extraction.toolsAndTechnologies.forEach((item, index) =>
    add(
      item,
      "tool_technology",
      { field: "toolsAndTechnologies", itemIndex: index },
      `tool-${index}`,
    ),
  );

  extraction.education.forEach((entry, index) => {
    const key = `education-${index}`;
    for (const field of [
      "institution",
      "degree",
      "fieldOfStudy",
      "startDate",
      "endDate",
      "description",
    ] as const) {
      add(entry[field], "education", { field, educationIndex: index }, key);
    }
  });

  extraction.certifications.forEach((entry, index) => {
    const key = `certification-${index}`;
    for (const field of ["name", "issuer", "date"] as const) {
      add(entry[field], "certification", { field, certificationIndex: index }, key);
    }
  });

  extraction.languages.forEach((entry, index) => {
    const key = `language-${index}`;
    add(entry.name, "language", { field: "name", languageIndex: index }, key);
    add(
      entry.proficiency,
      "language",
      { field: "proficiency", languageIndex: index },
      key,
    );
  });

  return {
    facts,
    rejectedUngrounded,
    missingInformation: [
      ...new Set(extraction.missingInformation.map((item) => item.trim())),
    ],
  };
}
