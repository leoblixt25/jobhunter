import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

process.env.JOB_SOURCE_MIN_INTERVAL_MS = "0";
process.env.JOB_SOURCE_MAX_RETRIES = "0";

import { fetchSourceJson } from "@/lib/jobs/http";
import { GreenhouseProvider } from "@/lib/jobs/greenhouse";
import { LeverProvider } from "@/lib/jobs/lever";
import { ManualFeedProvider } from "@/lib/jobs/manual-feed";
import { getJobSourceProvider } from "@/lib/jobs/registry";
import { sourceConfigSchemas, type JobSourceContext } from "@/lib/jobs/types";

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    json: async () => body,
  } as unknown as Response;
}

function contextFor(fetchImpl: ReturnType<typeof vi.fn>): JobSourceContext {
  return { fetch: fetchImpl as unknown as typeof fetch };
}

describe("job source adapters", () => {
  beforeEach(() => {
    process.env.JOB_SOURCE_MIN_INTERVAL_MS = "0";
    process.env.JOB_SOURCE_MAX_RETRIES = "0";
  });

  it("normalises Greenhouse public board data without adding claims", async () => {
    const raw = {
      id: 101,
      title: "Senior Engineer",
      absolute_url: "https://boards.greenhouse.io/acme/jobs/101",
      content:
        "<p>We build APIs.</p><h3>Responsibilities</h3><ul><li>Design services</li></ul><h3>Requirements</h3><ul><li>TypeScript experience</li></ul>",
      updated_at: "2026-01-01T00:00:00Z",
      first_published: "2026-01-02T00:00:00Z",
      location: { name: "Stockholm / Remote" },
      metadata: { salary: "$120,000 - $150,000 per year", industry: "Software" },
    };
    const fetchMock = vi.fn(async () => jsonResponse({ jobs: [raw] }));
    const config = { boardToken: "acme", employerName: "Acme" };

    const result = await new GreenhouseProvider().searchJobs(
      config,
      { title: "Engineer", location: "Stockholm", limit: 20, offset: 0 },
      contextFor(fetchMock),
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true",
      expect.objectContaining({ method: "GET", redirect: "error" }),
    );
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0]).toMatchObject({
      sourceIdentifier: "101",
      title: "Senior Engineer",
      employer: "Acme",
      remoteStatus: "remote",
      salaryMin: 120000,
      salaryMax: 150000,
      industry: "Software",
      applicationUrl: "https://boards.greenhouse.io/acme/jobs/101",
    });
    expect(result.jobs[0].responsibilities).toContain("Design services");
    expect(result.jobs[0].requiredSkills).toContain("TypeScript experience");
    expect(result.jobs[0].description).toContain("We build APIs.");
    expect(result.jobs[0].description).not.toContain("<ul>");
  });

  it("marks a Greenhouse posting as expired when the public endpoint returns 404", async () => {
    const provider = new GreenhouseProvider();
    const config = { boardToken: "acme" };
    const job = provider.normaliseJob(
      {
        id: 404,
        title: "Old Role",
        absolute_url: "https://boards.greenhouse.io/acme/jobs/404",
      },
      config,
    );
    const fetchMock = vi.fn(async () => jsonResponse({}, 404));

    await expect(
      provider.checkJobStatus(job, config, contextFor(fetchMock)),
    ).resolves.toMatchObject({ status: "expired" });
  });

  it("normalises Lever postings, categories, and list sections", async () => {
    const payload = [
      {
        id: "abc123",
        text: "Backend Engineer",
        descriptionPlain:
          "Join our platform team.\nResponsibilities\n- Build APIs\nRequirements\n- Node.js\nNice to have\n- GraphQL",
        lists: [{ text: "Perks", content: [{ text: "Gym membership" }] }],
        categories: {
          location: "Remote",
          salary: "€80,000 - €95,000",
          commitment: "Full-time",
          level: "Senior",
        },
        createdAt: 1_767_225_600_000,
        applyUrl: "https://jobs.lever.co/acme/abc123",
      },
    ];
    const fetchMock = vi.fn(async () => jsonResponse(payload));
    const config = { company: "acme" };

    const result = await new LeverProvider().searchJobs(
      config,
      { limit: 20, offset: 0 },
      contextFor(fetchMock),
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.lever.co/v0/postings/acme?mode=json",
      expect.objectContaining({ method: "GET" }),
    );
    expect(result.jobs[0]).toMatchObject({
      title: "Backend Engineer",
      employer: "acme",
      location: "Remote",
      remoteStatus: "remote",
      employmentType: "full_time",
      experienceLevel: "Senior",
      salaryMin: 80000,
      salaryMax: 95000,
      applicationUrl: "https://jobs.lever.co/acme/abc123",
    });
    expect(result.jobs[0].responsibilities).toContain("Build APIs");
    expect(result.jobs[0].requiredSkills).toContain("Node.js");
    expect(result.jobs[0].preferredSkills).toContain("GraphQL");
  });

  it("normalises a user-authorised HTTPS JSON feed only", async () => {
    const provider = new ManualFeedProvider();
    const config = { feedUrl: "https://careers.example.com/jobs.json" };
    const payload = [
      {
        id: "m1",
        title: "Data Engineer",
        employer: "Example AB",
        description: "Build reliable data pipelines.",
        url: "https://careers.example.com/jobs/m1",
        location: "Stockholm",
        remote: "hybrid",
        salaryText: "SEK 600000 - 720000 per year",
        responsibilities: ["Build pipelines"],
        requiredSkills: ["SQL"],
      },
    ];
    const fetchMock = vi.fn(async () => jsonResponse(payload));

    const result = await provider.searchJobs(
      config,
      { limit: 20, offset: 0 },
      contextFor(fetchMock),
    );

    expect(fetchMock).toHaveBeenCalledWith(
      config.feedUrl,
      expect.objectContaining({ method: "GET" }),
    );
    expect(result.jobs[0]).toMatchObject({
      sourceIdentifier: "m1",
      employer: "Example AB",
      remoteStatus: "hybrid",
      salaryMin: 600000,
      salaryMax: 720000,
      salaryCurrency: "SEK",
    });
    expect(result.jobs[0].requiredSkills).toContain("SQL");
    expect(
      sourceConfigSchemas.manual_feed.safeParse({
        feedUrl: "http://example.com/jobs.json",
      }).success,
    ).toBe(false);
  });

  it("retries transient upstream failures with backoff", async () => {
    process.env.JOB_SOURCE_MAX_RETRIES = "1";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, 503, { "retry-after": "0.001" }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));

    const result = await fetchSourceJson<{ ok: boolean }>({
      url: "https://api.example.com/jobs",
      sourceKey: "retry-test",
      fetch: fetchMock as unknown as typeof fetch,
    });

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("resolves only registered providers", () => {
    expect(getJobSourceProvider("greenhouse").id).toBe("greenhouse");
    expect(getJobSourceProvider("lever").id).toBe("lever");
    expect(getJobSourceProvider("manual_feed").id).toBe("manual_feed");
    expect(() => getJobSourceProvider("unknown")).toThrow("Unsupported job source");
  });
});
