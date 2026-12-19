import { createHash } from "node:crypto";
import { AppError } from "@/lib/errors";
import type {
  AnswerContent,
  QaSourceFact,
  QuestionCategory,
} from "@/lib/validation/application-qa";

export type AnswerJobContext = {
  title: string;
  employer: string;
  description: string;
  requiredSkills: string[];
  responsibilities: string[];
};

export type AnswerSelectionInput = {
  selectedFactIds: string[];
  missingFacts: string[];
  rationale: string[];
};

export type ValidatedAnswerSelection = {
  selectedFactIds: string[];
  missingFacts: string[];
  rationale: string[];
  warnings: string[];
};

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "at",
  "be",
  "by",
  "can",
  "do",
  "for",
  "from",
  "have",
  "how",
  "in",
  "is",
  "of",
  "on",
  "or",
  "our",
  "the",
  "to",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "with",
  "you",
  "your",
  "el",
  "la",
  "los",
  "las",
  "un",
  "una",
  "de",
  "del",
  "en",
  "por",
  "para",
  "con",
  "que",
  "se",
  "su",
  "cómo",
  "cuál",
  "cuándo",
  "dónde",
  "por qué",
]);

const LEGAL_PATTERNS = [
  /criminal|background check|conviction|record check/i,
  /disab|health|medical|illness|sick leave/i,
  /\bage\b|date of birth|birthday|older|young/i,
  /marital|married|single|divorc|children|pregnan|family status|caregiver/i,
  /religio|union|political|party affiliation/i,
  /nationality|citizenship|national origin|race|ethnic/i,
];

const QUESTION_PATTERNS: Array<[QuestionCategory, RegExp]> = [
  ["legal", LEGAL_PATTERNS[0]],
  [
    "work_authorization",
    /work authori|authori[sz]ed to work|right to work|visa|sponsor|eligible to work/i,
  ],
  ["salary", /salary|compensation|expected pay|pay range|wage|hourly rate|remuneraci/i],
  ["availability", /availab|start date|notice period|when can you|working hours|shift/i],
  ["location", /remote|hybrid|onsite|on-site|relocat|location|where are you based/i],
  ["education", /degree|education|university|college|diploma|certification/i],
  ["skills", /skill|tool|technolog|proficien|experience with|familiar with/i],
  ["experience", /experience|years|previous role|responsib|project|achievement/i],
  ["motivation", /why|motivat|interest|career goal|strength/i],
];

const CATEGORY_WEIGHTS: Record<QuestionCategory, Partial<Record<string, number>>> = {
  experience: {
    professional_summary: 4,
    employment_history: 4,
    job_title: 3,
    achievement: 3,
    responsibility: 2,
  },
  skills: { skill: 6, tool_technology: 6, language: 3, certification: 2 },
  education: { education: 6, certification: 4 },
  motivation: { professional_summary: 5, achievement: 3, job_title: 2 },
  availability: { personal_information: 3, employment_history: 1 },
  location: { personal_information: 5 },
  salary: { personal_information: 2, achievement: 1 },
  work_authorization: { personal_information: 4 },
  legal: { personal_information: 2 },
  other: { professional_summary: 3, skill: 2, achievement: 2 },
};

export const CONFIRMATION_REQUIRED_TEXT =
  "I need to review and confirm this answer before it is used.";
export const NO_VERIFIED_FACT_TEXT =
  "I do not have a verified fact for this question yet.";

export function normaliseText(value: string): string {
  return value.normalize("NFKC").replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

export function questionKey(question: string): string {
  const normalised = question
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return createHash("sha256").update(normalised).digest("hex");
}

export function tokenize(value: string): string[] {
  const words =
    value
      .normalize("NFKC")
      .toLocaleLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.filter((word) => word.length > 1 && !STOP_WORDS.has(word));
}

export function classifyQuestion(question: string): QuestionCategory {
  for (const [category, pattern] of QUESTION_PATTERNS) {
    if (pattern.test(question)) return category;
  }
  return "other";
}

export function detectLegalSignificance(
  question: string,
  classification: QuestionCategory,
): boolean {
  return (
    classification === "legal" ||
    classification === "work_authorization" ||
    LEGAL_PATTERNS.some((pattern) => pattern.test(question))
  );
}

export function detectConflicts(facts: QaSourceFact[]): string[] {
  const conflicts: string[] = [];
  const fieldGroups = new Map<string, Set<string>>();

  for (const fact of facts) {
    if (!fact.field || fact.category !== "personal_information") continue;
    const key = `${fact.category}|${fact.field}`;
    const values = fieldGroups.get(key) ?? new Set<string>();
    values.add(normaliseText(fact.description));
    fieldGroups.set(key, values);
  }
  for (const [key, values] of fieldGroups) {
    if (values.size > 1)
      conflicts.push(`Conflicting verified values for ${key.split("|")[1]}.`);
  }

  const yearValues = new Set<string>();
  for (const fact of facts) {
    for (const match of fact.description.matchAll(/(\d+(?:\.\d+)?)\s*\+?\s*years?/gi)) {
      yearValues.add(match[1]);
    }
  }
  if (yearValues.size > 1) {
    conflicts.push("Conflicting years-of-experience statements were found.");
  }

  return conflicts;
}

export function validateSelection(
  selection: AnswerSelectionInput,
  allowedIds: string[],
): ValidatedAnswerSelection {
  const allowed = new Set(allowedIds);
  const warnings: string[] = [];
  const selectedFactIds: string[] = [];
  const seen = new Set<string>();

  for (const id of selection.selectedFactIds) {
    if (!allowed.has(id)) {
      warnings.push(
        "The model referenced an unverified fact; that reference was discarded.",
      );
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    selectedFactIds.push(id);
  }

  return {
    selectedFactIds,
    missingFacts: [
      ...new Set(selection.missingFacts.map((item) => item.trim()).filter(Boolean)),
    ].slice(0, 10),
    rationale: selection.rationale
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 5),
    warnings: [...new Set(warnings)],
  };
}

export function rankFacts(
  facts: QaSourceFact[],
  question: string,
  job: AnswerJobContext,
  category: QuestionCategory,
  limit: number,
): QaSourceFact[] {
  const tokens = new Set(
    tokenize(
      [
        question,
        job.title,
        job.employer,
        job.description,
        ...job.requiredSkills,
        ...job.responsibilities,
      ].join(" "),
    ),
  );
  const weights = CATEGORY_WEIGHTS[category];

  return facts
    .map((fact, index) => ({
      fact,
      index,
      score:
        tokenize(fact.description).filter((word) => tokens.has(word)).length * 2 +
        (weights[fact.category] ?? 0),
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.fact);
}

function clampConfidence(value: number): number {
  return Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;
}

export function calculateConfidence(input: {
  modelConfidence: number;
  selectedCount: number;
  missingFacts: string[];
  conflicts: string[];
  needsUserInput: boolean;
  legalSignificance: boolean;
}): number {
  if (input.selectedCount === 0) return 0;
  let confidence = clampConfidence(input.modelConfidence);
  confidence = Math.min(confidence, 0.95);
  confidence -= input.conflicts.length * 0.25;
  if (input.missingFacts.length > 0) confidence = Math.min(confidence, 0.6);
  if (input.needsUserInput || input.legalSignificance)
    confidence = Math.min(confidence, 0.45);
  return clampConfidence(confidence);
}

export type ComposedAnswer = {
  content: AnswerContent;
  confidence: number;
  status: "draft" | "needs_user_input";
  warnings: string[];
};

export function composeAnswer(input: {
  question: string;
  category: QuestionCategory;
  job: AnswerJobContext;
  sources: QaSourceFact[];
  missingFacts: string[];
  rationale: string[];
  modelConfidence: number;
  needsUserInput: boolean;
  legalSignificance: boolean;
  conflicts: string[];
}): ComposedAnswer {
  const warnings: string[] = [...input.conflicts];
  const missingFacts = [...input.missingFacts];
  let text: string;
  let evidenceFactIds: string[] = [];

  if (input.legalSignificance || input.category === "legal") {
    text = CONFIRMATION_REQUIRED_TEXT;
    if (
      !missingFacts.includes("Explicit user confirmation is required for this question.")
    ) {
      missingFacts.push("Explicit user confirmation is required for this question.");
    }
  } else if (input.sources.length === 0) {
    text = NO_VERIFIED_FACT_TEXT;
    if (missingFacts.length === 0) {
      missingFacts.push(`A verified fact for ${input.category} is required.`);
    }
  } else {
    const factsText = input.sources.map((fact) => fact.description.trim()).join("; ");
    const punctuation = /[.!?]$/u.test(factsText) ? "" : ".";
    text = `For the ${input.job.title} role at ${input.job.employer}: ${factsText}${punctuation}`;
    evidenceFactIds = input.sources.map((fact) => fact.id);
  }

  const needsUserInput =
    input.needsUserInput ||
    input.legalSignificance ||
    input.category === "legal" ||
    input.sources.length === 0 ||
    missingFacts.length > 0 ||
    input.conflicts.length > 0;

  if (
    needsUserInput &&
    !warnings.includes("This answer needs user confirmation before approval.")
  ) {
    warnings.push("This answer needs user confirmation before approval.");
  }

  const confidence = calculateConfidence({
    modelConfidence: input.modelConfidence,
    selectedCount: evidenceFactIds.length,
    missingFacts,
    conflicts: input.conflicts,
    needsUserInput,
    legalSignificance: input.legalSignificance,
  });

  return {
    content: {
      text: text.slice(0, 2000),
      evidenceFactIds,
      missingFacts,
      rationale: input.rationale,
    },
    confidence,
    status: needsUserInput ? "needs_user_input" : "draft",
    warnings: [...new Set(warnings)],
  };
}

export function validateAnswerGrounding(
  content: AnswerContent,
  sources: QaSourceFact[],
  options: { strict?: boolean; baseline?: AnswerContent } = {},
): { warnings: string[]; unverifiedEdits: boolean } {
  const strict = options.strict ?? false;
  const byId = new Map(sources.map((source) => [source.id, source]));
  const warnings: string[] = [];
  let unverifiedEdits = false;

  function fail(message: string): void {
    if (strict) throw new AppError("VALIDATION_ERROR", message);
    warnings.push(message);
    unverifiedEdits = true;
  }

  if (options.baseline && options.baseline.text !== content.text) {
    fail("User-edited answer text must be re-checked before approval.");
  }
  if (
    options.baseline &&
    options.baseline.evidenceFactIds.join("|") !== content.evidenceFactIds.join("|")
  ) {
    fail("The verified evidence set was changed by an edit.");
  }

  for (const id of content.evidenceFactIds) {
    if (!byId.has(id))
      fail("An answer referenced a fact that is not in its verified source set.");
  }

  const isPlaceholder =
    normaliseText(content.text) === normaliseText(CONFIRMATION_REQUIRED_TEXT) ||
    normaliseText(content.text) === normaliseText(NO_VERIFIED_FACT_TEXT);
  if (!isPlaceholder && content.evidenceFactIds.length > 0) {
    const exact = content.evidenceFactIds
      .map((id) => byId.get(id))
      .filter((source): source is QaSourceFact => Boolean(source))
      .every((source) =>
        normaliseText(content.text).includes(normaliseText(source.description)),
      );
    if (!exact) fail("An answer claim is not an exact verified fact statement.");
  }

  return { warnings: [...new Set(warnings)], unverifiedEdits };
}

export function createAnswerInputHash(input: {
  questionKey: string;
  jobId: string;
  jobUpdatedAt: string;
  factIds: string[];
  promptVersion: string;
}): string {
  return createHash("sha256")
    .update(
      [
        input.promptVersion,
        input.questionKey,
        input.jobId,
        input.jobUpdatedAt,
        [...input.factIds].sort().join(","),
      ].join("|"),
    )
    .digest("hex");
}
