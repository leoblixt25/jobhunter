import { createHash } from "node:crypto";
import type { FactCategory } from "@/lib/career/fact-schema";
import { AppError } from "@/lib/errors";
import type {
  DocumentArtifactType,
  GeneratedContent,
  SourceFactSnapshot,
} from "@/lib/validation/document-generation";

export type JobGroundingContext = {
  title: string;
  employer: string;
  description: string;
  requiredSkills: string[];
  preferredSkills: string[];
  responsibilities: string[];
};

export type SelectionValidation = {
  selectedFactIds: string[];
  missingInformation: string[];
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
  "for",
  "from",
  "in",
  "into",
  "is",
  "of",
  "on",
  "or",
  "our",
  "the",
  "to",
  "with",
  "y",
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
  "y",
  "o",
  "que",
  "se",
  "su",
]);

export function normaliseText(value: string): string {
  return value.normalize("NFKC").replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

export function tokenize(value: string): string[] {
  const words =
    value
      .normalize("NFKC")
      .toLocaleLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.filter((word) => word.length > 1 && !STOP_WORDS.has(word));
}

export function validateSelection(
  selection: {
    selectedFactIds: string[];
    missingInformation: string[];
    rationale: string[];
  },
  allowedIds: string[],
): SelectionValidation {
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
    missingInformation: [
      ...new Set(selection.missingInformation.map((item) => item.trim()).filter(Boolean)),
    ].slice(0, 20),
    rationale: selection.rationale
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 10),
    warnings: [...new Set(warnings)],
  };
}

const CATEGORY_WEIGHTS: Record<
  DocumentArtifactType,
  Partial<Record<FactCategory, number>>
> = {
  summary: {
    professional_summary: 5,
    job_title: 4,
    achievement: 3,
    skill: 3,
    responsibility: 2,
  },
  cv: {
    employment_history: 4,
    job_title: 4,
    responsibility: 3,
    achievement: 3,
    education: 2,
    skill: 2,
  },
  cover_letter: {
    professional_summary: 4,
    achievement: 4,
    responsibility: 3,
    job_title: 3,
    skill: 2,
  },
  skills: {
    skill: 6,
    tool_technology: 6,
    language: 4,
    certification: 2,
  },
  improved_descriptions: {
    responsibility: 6,
    achievement: 6,
    job_title: 2,
  },
};

/** Deterministic fallback selection: only ever ranks facts that were supplied as verified. */
export function rankFacts(
  facts: SourceFactSnapshot[],
  job: JobGroundingContext,
  artifactType: DocumentArtifactType,
  limit: number,
): SourceFactSnapshot[] {
  const jobTokens = new Set(
    tokenize(
      [
        job.title,
        job.employer,
        job.description,
        ...job.requiredSkills,
        ...job.preferredSkills,
        ...job.responsibilities,
      ].join(" "),
    ),
  );
  const weights = CATEGORY_WEIGHTS[artifactType];

  return facts
    .map((fact, index) => {
      const relevance = tokenize(fact.description).filter((word) =>
        jobTokens.has(word),
      ).length;
      return { fact, index, score: relevance * 2 + (weights[fact.category] ?? 0) };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.fact);
}

export type ContentValidation = {
  warnings: string[];
  unverifiedEdits: boolean;
};

/**
 * Claims must be exact verified-fact statements. Template text is allowed only
 * when explicitly marked as non-claim copy; edits mark content for re-approval.
 */
export function validateGeneratedContent(
  content: GeneratedContent,
  sources: SourceFactSnapshot[],
  options: {
    strict?: boolean;
    baseline?: GeneratedContent;
  } = {},
): ContentValidation {
  const strict = options.strict ?? false;
  const byId = new Map(sources.map((source) => [source.id, source]));
  const warnings: string[] = [];
  let unverifiedEdits = false;

  function fail(message: string): void {
    if (strict) throw new AppError("VALIDATION_ERROR", message);
    warnings.push(message);
    unverifiedEdits = true;
  }

  content.sections.forEach((section, sectionIndex) => {
    section.items.forEach((item, itemIndex) => {
      const baselineItem = options.baseline?.sections[sectionIndex]?.items[itemIndex];
      if (baselineItem && baselineItem.text !== item.text) {
        fail("User-edited text must be re-checked before approval.");
      }
      if (baselineItem && baselineItem.factIds.join("|") !== item.factIds.join("|")) {
        fail("A fact reference was changed by an edit.");
      }
      if (baselineItem && baselineItem.kind !== item.kind) {
        fail("A verified claim was changed into template text (or vice versa).");
      }

      for (const id of item.factIds) {
        if (!byId.has(id)) {
          fail(
            "A claim referenced a fact that is not in this document's verified source set.",
          );
        }
      }

      if (item.kind === "claim") {
        const matches = item.factIds
          .map((id) => byId.get(id))
          .filter((source): source is SourceFactSnapshot => Boolean(source))
          .some(
            (source) => normaliseText(source.description) === normaliseText(item.text),
          );
        if (!matches) {
          fail("A candidate claim is not an exact verified fact statement.");
        }
      }
    });
  });

  return { warnings: [...new Set(warnings)], unverifiedEdits };
}

export function createGenerationInputHash(input: {
  jobId: string;
  artifactType: DocumentArtifactType;
  language: string;
  templateId: string;
  factIds: string[];
  jobUpdatedAt: string;
  promptVersion: string;
}): string {
  return createHash("sha256")
    .update(
      [
        input.promptVersion,
        input.jobId,
        input.jobUpdatedAt,
        input.artifactType,
        input.language,
        input.templateId,
        [...input.factIds].sort().join(","),
      ].join("|"),
    )
    .digest("hex");
}
