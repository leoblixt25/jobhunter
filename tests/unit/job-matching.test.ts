import { describe, expect, it } from "vitest";
import { normalisedJobSchema, type NormalisedJob } from "@/lib/jobs/types";
import { scoreJob } from "@/lib/matching/score";
import type { MatchCandidate, ScoreJobInput } from "@/lib/matching/types";
import { jobPreferencesSchema, type JobPreferencesInput } from "@/lib/validation/profile";

function makeJob(overrides: Partial<NormalisedJob> = {}): NormalisedJob {
  return normalisedJobSchema.parse({
    sourceIdentifier: "job-1",
    title: "Senior Engineer",
    employer: "Acme",
    description: "Build and maintain backend services.",
    applicationUrl: "https://careers.example.com/jobs/1",
    ...overrides,
  });
}

function makePreferences(
  overrides: Partial<JobPreferencesInput> = {},
): JobPreferencesInput {
  return jobPreferencesSchema.parse({
    desiredTitles: ["Engineer"],
    desiredLocations: [],
    remoteMode: "any",
    employmentTypes: [],
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    excludedCompanies: [],
    excludedKeywords: [],
    ...overrides,
  });
}

function makeCandidate(overrides: Partial<MatchCandidate> = {}): MatchCandidate {
  return {
    skills: [
      { name: "TypeScript", level: "advanced" },
      { name: "React", level: "advanced" },
    ],
    languages: [],
    workExperience: [
      {
        title: "Senior Engineer",
        startDate: "2020-01",
        endDate: "2026-01",
        description: "Built APIs and reviewed code.",
        achievements: ["Designed services"],
      },
    ],
    summary: "Backend engineer",
    locationText: "Stockholm",
    workAuthorization: {
      status: "permanent_resident",
      needsSponsorship: false,
      countryCode: "SE",
    },
    verifiedFacts: [],
    ...overrides,
  };
}

function input(overrides: Partial<ScoreJobInput> = {}): ScoreJobInput {
  return {
    job: makeJob({
      requiredSkills: ["TypeScript", "React"],
      preferredSkills: ["GraphQL"],
      responsibilities: ["Design services"],
      experienceLevel: "Senior",
      experienceYears: 5,
    }),
    candidate: makeCandidate(),
    preferences: makePreferences(),
    ...overrides,
  };
}

describe("explainable job matching", () => {
  it("scores matched required skills and does not reject for missing preferred skills", () => {
    const result = scoreJob(input());

    expect(result.skillScore).toBeGreaterThan(60);
    expect(result.overallScore).toBeGreaterThanOrEqual(65);
    const graphqlConcern = result.concerns.find((item) =>
      item.reason.includes("GraphQL"),
    );
    expect(graphqlConcern?.importance).toBe("preferred");
    expect(
      result.missingQualifications.some((item) => item.reason.includes("GraphQL")),
    ).toBe(false);
    expect(result.strongAreas.some((item) => item.reason.includes("TypeScript"))).toBe(
      true,
    );
  });

  it("caps and explains a confirmed missing mandatory skill", () => {
    const result = scoreJob(
      input({ job: makeJob({ requiredSkills: ["Kubernetes"], title: "Engineer" }) }),
    );

    expect(result.overallScore).toBeLessThanOrEqual(64);
    expect(result.verdict).toBe("weak");
    expect(
      result.missingQualifications.some((item) => item.reason.includes("Kubernetes")),
    ).toBe(true);
  });

  it("treats a no-sponsorship conflict as a mandatory work authorisation gap", () => {
    const result = scoreJob(
      input({
        job: makeJob({
          description:
            "No sponsorship available. You must be authorized to work in the US.",
        }),
        candidate: makeCandidate({
          workAuthorization: {
            status: "requires_sponsorship",
            needsSponsorship: true,
            countryCode: "SE",
          },
        }),
      }),
    );

    expect(result.factorScores.workAuthorization).toBe(0);
    expect(
      result.mandatoryChecks.some((item) => item.reason.includes("sponsorship")),
    ).toBe(true);
    expect(result.verdict).toBe("weak");
  });

  it("explains a salary shortfall without making it a mandatory rejection", () => {
    const result = scoreJob(
      input({
        job: makeJob({
          requiredSkills: [],
          preferredSkills: [],
          responsibilities: [],
          experienceLevel: null,
          experienceYears: null,
          salaryMin: 60000,
          salaryMax: 70000,
          salaryCurrency: "USD",
          salaryText: "$60,000 - $70,000 per year",
        }),
        preferences: makePreferences({ salaryMin: 100000, salaryCurrency: "USD" }),
      }),
    );

    expect(result.salaryScore).toBe(30);
    expect(
      result.concerns.some((item) => item.reason.includes("below your minimum")),
    ).toBe(true);
    expect(result.verdict).toBe("moderate");
  });

  it("honours custom recommendation thresholds", () => {
    const base = input();
    const defaultResult = scoreJob(base);
    const strictResult = scoreJob({
      ...base,
      config: {
        recommendedScore: 90,
        strongScore: 95,
        weights: base.preferences.matching.weights,
      },
    });

    expect(defaultResult.overallScore).toBeGreaterThanOrEqual(65);
    expect(strictResult.verdict).toBe("weak");
  });

  it("does not use sensitive candidate attributes in scoring or explanations", () => {
    const sensitiveCandidate = {
      ...makeCandidate(),
      age: 99,
      gender: "sensitive-marker",
      photo: "sensitive-photo",
    };
    const result = scoreJob(input({ candidate: sensitiveCandidate }));

    expect(JSON.stringify(result)).not.toContain("sensitive-marker");
    expect(JSON.stringify(result)).not.toContain("sensitive-photo");
    expect(JSON.stringify(result)).not.toContain('"age"');
  });
});
