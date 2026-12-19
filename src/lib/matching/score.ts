import type { NormalisedJob } from "@/lib/jobs/types";
import type { MatchConfigInput } from "@/lib/validation/profile";
import type {
  JobMatchResult,
  MatchCandidate,
  MatchCheck,
  MatchFactor,
  ScoreJobInput,
} from "./types";

const STOP_WORDS = new Set([
  "and",
  "for",
  "with",
  "from",
  "that",
  "this",
  "will",
  "you",
  "your",
  "our",
  "the",
  "have",
  "has",
  "been",
  "are",
  "was",
  "who",
  "what",
  "when",
  "where",
  "about",
  "into",
  "using",
  "work",
  "team",
  "role",
  "years",
  "year",
]);

const DEFAULT_CONFIG: MatchConfigInput = {
  recommendedScore: 65,
  strongScore: 80,
  weights: {
    skills: 30,
    experience: 20,
    responsibilities: 10,
    industry: 5,
    seniority: 5,
    location: 10,
    remote: 5,
    salary: 10,
    languages: 3,
    workAuthorization: 2,
  },
};

type FactorResult = { score: number; checks: MatchCheck[] };

function clamp(value: number): number {
  return Math.round(Math.min(100, Math.max(0, value)) * 100) / 100;
}

function normalise(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[._/]+/g, " ")
    .replace(/[^a-z0-9+\-#\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(value: string): string[] {
  return [
    ...new Set(
      normalise(value)
        .split(" ")
        .filter((word) => word.length >= 3 && !STOP_WORDS.has(word)),
    ),
  ];
}

function includesTerm(haystack: string, needle: string): boolean {
  const hay = normalise(haystack);
  const term = normalise(needle);
  if (!term || term.length < 2) return false;
  return (
    hay === term ||
    hay.includes(` ${term} `) ||
    hay.startsWith(`${term} `) ||
    hay.endsWith(` ${term}`)
  );
}

function overlap(left: string, right: string): number {
  const a = tokens(left);
  const b = new Set(tokens(right));
  if (!a.length || !b.size) return 0;
  return a.filter((token) => b.has(token)).length / a.length;
}

function short(value: string, max = 160): string {
  const text = value.trim().replace(/\s+/g, " ");
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function check(
  factor: MatchFactor,
  importance: MatchCheck["importance"],
  status: MatchCheck["status"],
  reason: string,
  evidence: string[] = [],
): MatchCheck {
  return {
    factor,
    importance,
    status,
    reason: short(reason),
    evidence: evidence.map((item) => short(item)),
  };
}

function parseYear(value: string | undefined): number | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.getFullYear();
}

function candidateYears(candidate: MatchCandidate): number | null {
  const currentYear = new Date().getFullYear();
  const durations = candidate.workExperience
    .map((role) => {
      const start = parseYear(role.startDate);
      if (start === null) return null;
      const end = role.isCurrent ? currentYear : (parseYear(role.endDate) ?? start);
      return Math.max(0, end - start);
    })
    .filter((value): value is number => value !== null);
  return durations.length ? Math.max(...durations) : null;
}

function seniorityRank(text: string): number | null {
  const value = normalise(text);
  if (/principal|staff|lead|senior|director/.test(value)) return 4;
  if (/mid|intermediate/.test(value)) return 3;
  if (/junior|entry|graduate|intern/.test(value)) return 1;
  return null;
}

function requiredYears(job: NormalisedJob): number | null {
  if (typeof job.experienceYears === "number") return job.experienceYears;
  const rank = seniorityRank(`${job.experienceLevel ?? ""} ${job.title}`);
  if (rank === 4) return 5;
  if (rank === 3) return 3;
  if (rank === 1) return 0;
  return null;
}

function candidateSkillTexts(candidate: MatchCandidate): string[] {
  return [
    ...candidate.skills.map((item) => item.name),
    ...candidate.verifiedFacts
      .filter((fact) => ["skill", "tool_technology"].includes(fact.category))
      .map((fact) => fact.description),
  ];
}

function jobSearchable(job: NormalisedJob): string {
  return [
    job.title,
    job.description,
    job.responsibilities.join("\n"),
    job.requiredSkills.join("\n"),
    job.preferredSkills.join("\n"),
    job.location ?? "",
    job.experienceLevel ?? "",
  ].join("\n");
}

function scoreSkills(job: NormalisedJob, candidate: MatchCandidate): FactorResult {
  const known = candidateSkillTexts(candidate);
  const checks: MatchCheck[] = [];
  const matchedRequired: string[] = [];
  const matchedPreferred: string[] = [];

  for (const required of job.requiredSkills) {
    const evidence = known.find((item) => includesTerm(item, required));
    if (evidence) {
      matchedRequired.push(required);
      checks.push(
        check(
          "skills",
          "mandatory",
          "matched",
          `Required skill "${required}" is supported by your verified skill "${evidence}".`,
          [evidence],
        ),
      );
    } else {
      checks.push(
        check(
          "skills",
          "mandatory",
          "missing",
          `Required skill "${required}" is not present in your verified skills.`,
        ),
      );
    }
  }

  for (const preferred of job.preferredSkills) {
    if (matchedRequired.includes(preferred)) continue;
    const evidence = known.find((item) => includesTerm(item, preferred));
    if (evidence) {
      matchedPreferred.push(preferred);
      checks.push(
        check(
          "skills",
          "preferred",
          "matched",
          `Preferred skill "${preferred}" is supported by your verified skill "${evidence}".`,
          [evidence],
        ),
      );
    } else {
      checks.push(
        check(
          "skills",
          "preferred",
          "missing",
          `Preferred skill "${preferred}" is not present in your verified skills.`,
        ),
      );
    }
  }

  const requiredScore = job.requiredSkills.length
    ? (matchedRequired.length / job.requiredSkills.length) * 100
    : null;
  const preferredScore = job.preferredSkills.length
    ? (matchedPreferred.length / job.preferredSkills.length) * 100
    : null;
  const score =
    requiredScore === null
      ? (preferredScore ?? 70)
      : preferredScore === null
        ? requiredScore
        : requiredScore * 0.8 + preferredScore * 0.2;

  return { score: clamp(score), checks };
}

function scoreExperience(job: NormalisedJob, candidate: MatchCandidate): FactorResult {
  const needed = requiredYears(job);
  const actual = candidateYears(candidate);
  if (needed === null) {
    return {
      score: 70,
      checks: [
        check(
          "experience",
          "preferred",
          "unknown",
          "The job does not state a required number of years of experience.",
        ),
      ],
    };
  }
  if (actual === null) {
    return {
      score: 60,
      checks: [
        check(
          "experience",
          "mandatory",
          "unknown",
          `Add employment dates to assess the job's ${needed} year experience requirement.`,
        ),
      ],
    };
  }

  const ratio = needed === 0 ? 1 : actual / needed;
  const score = ratio >= 1 ? 100 : ratio >= 0.8 ? 85 : ratio * 100;
  const status = ratio >= 1 ? "matched" : ratio >= 0.8 ? "partial" : "missing";
  return {
    score: clamp(score),
    checks: [
      check(
        "experience",
        "mandatory",
        status,
        `You have ${actual} documented year${actual === 1 ? "" : "s"} of experience; the job requires ${needed}.`,
      ),
    ],
  };
}

function candidateExperienceText(candidate: MatchCandidate): string {
  return [
    candidate.summary ?? "",
    ...candidate.workExperience.flatMap((role) => [
      role.title,
      role.description ?? "",
      ...(role.achievements ?? []),
    ]),
    ...candidate.verifiedFacts
      .filter((fact) =>
        ["responsibility", "achievement", "professional_summary"].includes(fact.category),
      )
      .map((fact) => fact.description),
  ].join("\n");
}

function scoreResponsibilities(
  job: NormalisedJob,
  candidate: MatchCandidate,
): FactorResult {
  if (!job.responsibilities.length) {
    return {
      score: 70,
      checks: [
        check(
          "responsibilities",
          "preferred",
          "unknown",
          "The job posting does not list explicit responsibilities.",
        ),
      ],
    };
  }
  const candidateText = candidateExperienceText(candidate);
  const checks: MatchCheck[] = [];
  let total = 0;
  for (const responsibility of job.responsibilities) {
    const score = overlap(responsibility, candidateText);
    total += score;
    if (score >= 0.5) {
      checks.push(
        check(
          "responsibilities",
          "preferred",
          "matched",
          `Responsibility "${short(responsibility, 90)}" aligns with your documented experience.`,
        ),
      );
    } else {
      checks.push(
        check(
          "responsibilities",
          "preferred",
          "missing",
          `No verified experience was found for responsibility "${short(responsibility, 90)}".`,
        ),
      );
    }
  }
  return { score: clamp((total / job.responsibilities.length) * 100), checks };
}

function scoreIndustry(job: NormalisedJob, candidate: MatchCandidate): FactorResult {
  if (!job.industry) {
    return {
      score: 70,
      checks: [
        check("industry", "preferred", "unknown", "The job does not state an industry."),
      ],
    };
  }
  const text = candidateExperienceText(candidate);
  const matched = includesTerm(text, job.industry) || overlap(job.industry, text) >= 0.6;
  return {
    score: matched ? 100 : 55,
    checks: [
      check(
        "industry",
        "preferred",
        matched ? "matched" : "unknown",
        matched
          ? `Your experience mentions the job's industry: ${job.industry}.`
          : `The job's industry (${job.industry}) is not mentioned in your verified experience.`,
      ),
    ],
  };
}

function scoreSeniority(job: NormalisedJob, candidate: MatchCandidate): FactorResult {
  const jobRank = seniorityRank(`${job.experienceLevel ?? ""} ${job.title}`);
  const candidateRank = seniorityRank(candidate.workExperience[0]?.title ?? "");
  if (jobRank === null || candidateRank === null) {
    return {
      score: 70,
      checks: [
        check(
          "seniority",
          "preferred",
          "unknown",
          "Seniority could not be compared from the available titles.",
        ),
      ],
    };
  }
  const distance = Math.abs(jobRank - candidateRank);
  const status = distance === 0 ? "matched" : distance === 1 ? "partial" : "missing";
  return {
    score: clamp(distance === 0 ? 100 : distance === 1 ? 75 : 45),
    checks: [
      check(
        "seniority",
        "preferred",
        status,
        `The job's seniority is ${distance === 0 ? "aligned with" : distance === 1 ? "close to" : "different from"} your most recent role.`,
      ),
    ],
  };
}

function scoreLocation(
  job: NormalisedJob,
  candidate: MatchCandidate,
  preferences: ScoreJobInput["preferences"],
): FactorResult {
  const desired = [...preferences.desiredLocations, candidate.locationText ?? ""]
    .map((item) => item.trim())
    .filter(Boolean);
  if (!desired.length) {
    return {
      score: 70,
      checks: [
        check(
          "location",
          "preferred",
          "unknown",
          "Add a location preference or profile location to evaluate job location.",
        ),
      ],
    };
  }
  const jobLocation = job.location ?? "";
  const matched = desired.some(
    (item) => includesTerm(jobLocation, item) || includesTerm(item, jobLocation),
  );
  if (matched) {
    return {
      score: 100,
      checks: [
        check(
          "location",
          "preferred",
          "matched",
          `Job location "${jobLocation}" matches your location preference.`,
          [jobLocation],
        ),
      ],
    };
  }
  if (job.remoteStatus === "remote" || job.remoteStatus === "hybrid") {
    return {
      score: 75,
      checks: [
        check(
          "location",
          "preferred",
          "partial",
          `The role is ${job.remoteStatus}, which may not require your preferred location.`,
        ),
      ],
    };
  }
  return {
    score: 35,
    checks: [
      check(
        "location",
        "preferred",
        "missing",
        `Job location "${jobLocation || "not specified"}" does not match your preferred locations.`,
      ),
    ],
  };
}

function scoreRemote(
  job: NormalisedJob,
  preferences: ScoreJobInput["preferences"],
): FactorResult {
  const mode = preferences.remoteMode;
  if (mode === "any") {
    return { score: job.remoteStatus === "unknown" ? 80 : 100, checks: [] };
  }
  const matrix: Record<typeof mode, Record<NormalisedJob["remoteStatus"], number>> = {
    remote: { remote: 100, hybrid: 60, onsite: 25, unknown: 50 },
    hybrid: { remote: 80, hybrid: 100, onsite: 50, unknown: 50 },
    onsite: { remote: 30, hybrid: 70, onsite: 100, unknown: 50 },
  };
  const score = matrix[mode][job.remoteStatus];
  const status = score >= 90 ? "matched" : score >= 60 ? "partial" : "missing";
  return {
    score,
    checks: [
      check(
        "remote",
        "preferred",
        status,
        `You prefer ${mode} work; the job is marked ${job.remoteStatus}.`,
      ),
    ],
  };
}

function scoreSalary(
  job: NormalisedJob,
  preferences: ScoreJobInput["preferences"],
): FactorResult {
  const minimum = preferences.salaryMin ?? null;
  const jobMax = job.salaryMax ?? job.salaryMin;
  if (minimum === null || jobMax === null) {
    return {
      score: 70,
      checks: [
        check(
          "salary",
          "preferred",
          "unknown",
          "Salary could not be compared because the job or your preference has no explicit range.",
        ),
      ],
    };
  }
  const currencyMismatch =
    Boolean(preferences.salaryCurrency && job.salaryCurrency) &&
    normalise(preferences.salaryCurrency ?? "") !== normalise(job.salaryCurrency ?? "");
  const meets = jobMax >= minimum;
  const score = currencyMismatch ? 50 : meets ? 100 : 30;
  return {
    score,
    checks: [
      check(
        "salary",
        "preferred",
        meets && !currencyMismatch ? "matched" : "partial",
        currencyMismatch
          ? `The job salary currency (${job.salaryCurrency}) differs from your preference (${preferences.salaryCurrency}).`
          : meets
            ? `The posted salary is at or above your minimum of ${minimum}.`
            : `The posted salary is below your minimum of ${minimum}.`,
        job.salaryText ? [job.salaryText] : [],
      ),
    ],
  };
}

function scoreLanguages(job: NormalisedJob, candidate: MatchCandidate): FactorResult {
  const text = jobSearchable(job);
  const mentioned = candidate.languages.filter(
    (language) => language.name.length > 2 && includesTerm(text, language.name),
  );
  if (!mentioned.length) {
    return {
      score: 85,
      checks: [
        check(
          "languages",
          "preferred",
          "unknown",
          "No specific language requirement was detected in the job posting.",
        ),
      ],
    };
  }
  const checks: MatchCheck[] = [];
  let score = 0;
  for (const language of mentioned) {
    const proficient = ["native", "fluent", "professional"].includes(
      language.proficiency,
    );
    score += proficient ? 100 : 60;
    checks.push(
      check(
        "languages",
        "preferred",
        proficient ? "matched" : "partial",
        `The job mentions ${language.name}; your stated proficiency is ${language.proficiency}.`,
      ),
    );
  }
  return { score: clamp(score / mentioned.length), checks };
}

function scoreWorkAuthorization(
  job: NormalisedJob,
  candidate: MatchCandidate,
): FactorResult {
  const text = normalise(jobSearchable(job));
  const noSponsorship =
    /no sponsorship|without sponsorship|not provide sponsorship|must be authorized|work authorization required/.test(
      text,
    );
  const sponsorshipAvailable = /sponsorship available|will sponsor|visa sponsorship/.test(
    text,
  );
  if (!noSponsorship && !sponsorshipAvailable) {
    return {
      score: 85,
      checks: [
        check(
          "workAuthorization",
          "preferred",
          "unknown",
          "The job posting does not state a work authorisation or sponsorship condition.",
        ),
      ],
    };
  }
  const auth = candidate.workAuthorization;
  if (!auth) {
    return {
      score: 50,
      checks: [
        check(
          "workAuthorization",
          "mandatory",
          "unknown",
          "Add your work authorisation to evaluate the job's sponsorship condition.",
        ),
      ],
    };
  }
  if (noSponsorship && auth.needsSponsorship) {
    return {
      score: 0,
      checks: [
        check(
          "workAuthorization",
          "mandatory",
          "missing",
          "The job does not offer sponsorship and your profile says you need sponsorship.",
        ),
      ],
    };
  }
  const authorised = ["citizen", "permanent_resident", "work_permit"].includes(
    auth.status,
  );
  if (noSponsorship && authorised && !auth.needsSponsorship) {
    return {
      score: 100,
      checks: [
        check(
          "workAuthorization",
          "mandatory",
          "matched",
          `Your stated authorisation (${auth.status}) meets the job's no-sponsorship condition.`,
        ),
      ],
    };
  }
  return {
    score: 70,
    checks: [
      check(
        "workAuthorization",
        "mandatory",
        "partial",
        "The job's sponsorship condition needs confirmation against your authorisation details.",
      ),
    ],
  };
}

function exclusionChecks(
  job: NormalisedJob,
  preferences: ScoreJobInput["preferences"],
): MatchCheck[] {
  const text = jobSearchable(job);
  const checks: MatchCheck[] = [];
  for (const company of preferences.excludedCompanies) {
    if (includesTerm(job.employer, company)) {
      checks.push(
        check(
          "industry",
          "mandatory",
          "missing",
          `Employer "${job.employer}" is on your exclusion list.`,
        ),
      );
    }
  }
  for (const keyword of preferences.excludedKeywords) {
    if (includesTerm(text, keyword)) {
      checks.push(
        check(
          "responsibilities",
          "mandatory",
          "missing",
          `The posting contains your excluded keyword "${keyword}".`,
        ),
      );
    }
  }
  return checks;
}

export function scoreJob(input: ScoreJobInput): JobMatchResult {
  const config = input.config ?? DEFAULT_CONFIG;
  const factors: Record<MatchFactor, FactorResult> = {
    skills: scoreSkills(input.job, input.candidate),
    experience: scoreExperience(input.job, input.candidate),
    responsibilities: scoreResponsibilities(input.job, input.candidate),
    industry: scoreIndustry(input.job, input.candidate),
    seniority: scoreSeniority(input.job, input.candidate),
    location: scoreLocation(input.job, input.candidate, input.preferences),
    remote: scoreRemote(input.job, input.preferences),
    salary: scoreSalary(input.job, input.preferences),
    languages: scoreLanguages(input.job, input.candidate),
    workAuthorization: scoreWorkAuthorization(input.job, input.candidate),
  };

  const factorScores = Object.fromEntries(
    (Object.keys(factors) as MatchFactor[]).map((factor) => [
      factor,
      factors[factor].score,
    ]),
  ) as Record<MatchFactor, number>;

  const weights = config.weights;
  const totalWeight = (Object.keys(weights) as MatchFactor[]).reduce(
    (sum, factor) => sum + weights[factor],
    0,
  );
  const weighted = (Object.keys(factors) as MatchFactor[]).reduce(
    (sum, factor) => sum + factors[factor].score * weights[factor],
    0,
  );
  let overallScore = clamp(totalWeight > 0 ? weighted / totalWeight : 0);

  const mandatoryChecks = [
    ...exclusionChecks(input.job, input.preferences),
    ...(Object.keys(factors) as MatchFactor[])
      .flatMap((factor) => factors[factor].checks)
      .filter((item) => item.importance === "mandatory"),
  ];
  const preferredChecks = (Object.keys(factors) as MatchFactor[])
    .flatMap((factor) => factors[factor].checks)
    .filter((item) => item.importance === "preferred");

  // Only confirmed mandatory mismatches cap the score. Missing preferred skills never do.
  const confirmedMandatoryGap = mandatoryChecks.some((item) => item.status === "missing");
  if (confirmedMandatoryGap) {
    overallScore = Math.min(overallScore, Math.max(0, config.recommendedScore - 1));
  }

  const verdict =
    overallScore >= config.strongScore
      ? "strong"
      : overallScore >= config.recommendedScore
        ? "moderate"
        : "weak";

  const rankByWeight = (items: MatchCheck[]): MatchCheck[] =>
    [...items].sort((a, b) => weights[b.factor] - weights[a.factor]);
  const uniqueByReason = (items: MatchCheck[]): MatchCheck[] => {
    const seen = new Set<string>();
    return items.filter((item) => {
      if (seen.has(item.reason)) return false;
      seen.add(item.reason);
      return true;
    });
  };
  const allChecks = rankByWeight([...mandatoryChecks, ...preferredChecks]);

  return {
    overallScore,
    skillScore: factorScores.skills,
    experienceScore: factorScores.experience,
    locationScore: factorScores.location,
    salaryScore: factorScores.salary,
    verdict,
    factorScores,
    strongAreas: uniqueByReason(
      allChecks.filter((item) => item.status === "matched"),
    ).slice(0, 6),
    missingQualifications: uniqueByReason(
      mandatoryChecks.filter(
        (item) => item.status === "missing" || item.status === "partial",
      ),
    ).slice(0, 8),
    concerns: uniqueByReason(
      allChecks.filter(
        (item) =>
          item.status === "missing" ||
          item.status === "unknown" ||
          item.status === "partial",
      ),
    ).slice(0, 8),
    reasons: uniqueByReason(allChecks).slice(0, 8),
    mandatoryChecks,
    preferredChecks,
    model: "deterministic-v1",
  };
}

export { DEFAULT_CONFIG as DEFAULT_MATCH_CONFIG };
