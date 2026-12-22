import { describe, expect, it } from "vitest";
import { runAutomationPipeline } from "@/lib/automation/pipeline";
import type {
  AutomationAdapters,
  AutomationPipelineInput,
  DiscoveredJob,
  NormalisedAutomationJob,
} from "@/lib/automation/types";

const discovered: DiscoveredJob[] = [
  {
    sourceId: "source-1",
    sourceIdentifier: "job-1",
    title: "Senior Engineer",
    employer: "Example AB",
    description: "Build reliable systems.",
    applicationUrl: "https://example.test/jobs/1",
    requiredSkills: ["TypeScript"],
    responsibilities: ["Design services"],
  },
  {
    sourceId: "source-1",
    sourceIdentifier: "job-1-duplicate",
    title: "Senior Engineer",
    employer: "Example AB",
    description: "Duplicate listing.",
    applicationUrl: "https://example.test/jobs/1?utm=duplicate",
    requiredSkills: ["TypeScript"],
    responsibilities: ["Design services"],
  },
  {
    sourceId: "source-1",
    sourceIdentifier: "job-2",
    title: "Junior Engineer",
    employer: "Other AB",
    description: "Learn systems.",
    applicationUrl: "https://example.test/jobs/2",
    requiredSkills: ["TypeScript"],
    responsibilities: ["Write tests"],
  },
];

function normalise(job: DiscoveredJob, suffix: string): NormalisedAutomationJob {
  return {
    ...job,
    dedupeKey: `${job.sourceIdentifier}-${suffix}`,
    normalised: true,
  };
}

function mockAdapters(overrides: Partial<AutomationAdapters> = {}): AutomationAdapters {
  return {
    async discovery() {
      return discovered;
    },
    async normalisation({ jobs }) {
      return jobs.map((job, index) => normalise(job, String(index)));
    },
    async dedupe({ jobs }) {
      return { jobs: [jobs[0], jobs[2]], duplicates: 1 };
    },
    async matching({ job }) {
      const strong = job.sourceIdentifier === "job-1";
      return {
        jobId: job.sourceIdentifier,
        score: strong ? 92 : 45,
        eligible: strong,
        reasons: [],
      };
    },
    async generation() {
      return { created: true };
    },
    async qa() {
      return { answered: 1, legalPending: 0 };
    },
    async eligibility() {
      return { ok: true };
    },
    async preparation() {
      return { applicationId: "application-1" };
    },
    async submission() {
      return { status: "needs_user_action" };
    },
    ...overrides,
  };
}

function input(
  overrides: Partial<AutomationPipelineInput> = {},
): AutomationPipelineInput {
  return {
    userId: "user-1",
    runId: "run-1",
    scheduleId: "schedule-1",
    filters: { status: "active", limit: 20, offset: 0 },
    sourceIds: [],
    matchThreshold: 65,
    maxJobs: 10,
    maxDrafts: 5,
    autoPrepare: false,
    submissionMode: "off",
    ...overrides,
  };
}

describe("automation pipeline (mock adapters)", () => {
  it("runs discovery, normalisation, dedupe and matching in order", async () => {
    const stages: string[] = [];
    const adapters = mockAdapters({
      async discovery() {
        stages.push("discovery");
        return discovered;
      },
      async normalisation({ jobs }) {
        stages.push("normalisation");
        return jobs.map((job, index) => normalise(job, String(index)));
      },
      async dedupe({ jobs }) {
        stages.push("dedupe");
        return { jobs: [jobs[0], jobs[2]], duplicates: 1 };
      },
      async matching({ job }) {
        stages.push("matching");
        return {
          jobId: job.sourceIdentifier,
          score: job.sourceIdentifier === "job-1" ? 92 : 80,
          eligible: true,
          reasons: [],
        };
      },
      async generation() {
        stages.push("generation");
        return { created: true };
      },
      async qa() {
        stages.push("qa");
        return { answered: 1, legalPending: 0 };
      },
      async eligibility() {
        stages.push("eligibility");
        return { ok: true };
      },
    });
    const result = await runAutomationPipeline(input(), adapters);
    expect([...new Set(stages)]).toEqual([
      "discovery",
      "normalisation",
      "dedupe",
      "matching",
      "generation",
      "qa",
      "eligibility",
    ]);
    expect(result.discovered).toBe(3);
    expect(result.duplicates).toBe(1);
    expect(result.matched).toBe(2);
    expect(result.prepared).toBe(0);
    expect(result.submitted).toBe(0);
  });

  it("does not prepare or submit when autoPrepare is off", async () => {
    let preparationCalls = 0;
    let submissionCalls = 0;
    const result = await runAutomationPipeline(
      input({ autoPrepare: false, submissionMode: "assisted" }),
      mockAdapters({
        async preparation() {
          preparationCalls += 1;
          return { applicationId: "should-not-happen" };
        },
        async submission() {
          submissionCalls += 1;
          return { status: "submitted" };
        },
      }),
    );
    expect(preparationCalls).toBe(0);
    expect(submissionCalls).toBe(0);
    expect(result.warnings).toContain(
      "Automatic preparation is disabled; no package was created.",
    );
  });

  it("never claims an external submission in assisted mode", async () => {
    const result = await runAutomationPipeline(
      input({ autoPrepare: true, submissionMode: "assisted" }),
      mockAdapters(),
    );
    expect(result.prepared).toBe(1);
    expect(result.submitted).toBe(0);
  });

  it("surfaces legal attestation warnings and blocks eligibility", async () => {
    const result = await runAutomationPipeline(
      input({ autoPrepare: true, submissionMode: "assisted" }),
      mockAdapters({
        async qa() {
          return { answered: 1, legalPending: 1 };
        },
        async eligibility({ qa }) {
          return qa.legalPending > 0
            ? { ok: false, reason: "Legal attestation pending." }
            : { ok: true };
        },
      }),
    );
    expect(result.prepared).toBe(0);
    expect(result.warnings.some((warning) => warning.includes("legal"))).toBe(true);
    expect(result.warnings).toContain("Legal attestation pending.");
  });

  it("returns early when discovery is empty or no jobs match", async () => {
    const empty = await runAutomationPipeline(
      input(),
      mockAdapters({
        async discovery() {
          return [];
        },
      }),
    );
    expect(empty.warnings[0]).toContain("Discovery returned no jobs");
    const noMatch = await runAutomationPipeline(
      input({ matchThreshold: 100 }),
      mockAdapters(),
    );
    expect(noMatch.matched).toBe(0);
    expect(noMatch.warnings).toContain("No jobs met the configured match threshold.");
  });
});
