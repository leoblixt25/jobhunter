import { stageIdempotencyKey } from "@/lib/automation/state-machine";
import type {
  AutomationAdapters,
  AutomationMatch,
  AutomationPipelineInput,
  AutomationPipelineResult,
  NormalisedAutomationJob,
} from "@/lib/automation/types";

type Stage = { runId: string; taskType: keyof AutomationAdapters; key: string };

function stage(
  input: AutomationPipelineInput,
  taskType: keyof AutomationAdapters,
): Stage {
  return {
    runId: input.runId,
    taskType,
    key: stageIdempotencyKey(input.runId, taskType),
  };
}

function emptyResult(): AutomationPipelineResult {
  return {
    discovered: 0,
    normalised: 0,
    duplicates: 0,
    matched: 0,
    generated: 0,
    qa: 0,
    eligible: 0,
    prepared: 0,
    submitted: 0,
    jobIds: [],
    applicationIds: [],
    warnings: [],
  };
}

/**
 * Runs every Phase 9 stage through injected adapters. The same pipeline is used by
 * the DB-backed workers and by mock end-to-end tests, so tests exercise the real order,
 * idempotency keys and approval gates without cloud resources.
 */
export async function runAutomationPipeline(
  input: AutomationPipelineInput,
  adapters: AutomationAdapters,
): Promise<AutomationPipelineResult> {
  const result = emptyResult();
  const warnings = result.warnings;

  const discovered = await adapters.discovery({ ...input, ...stage(input, "discovery") });
  result.discovered = discovered.length;
  if (discovered.length === 0) {
    warnings.push("Discovery returned no jobs; later stages were skipped.");
    return result;
  }

  const normalised = await adapters.normalisation({
    ...stage(input, "normalisation"),
    jobs: discovered,
  });
  result.normalised = normalised.length;

  const deduped = await adapters.dedupe({ ...stage(input, "dedupe"), jobs: normalised });
  result.duplicates = deduped.duplicates;
  const candidates = deduped.jobs.slice(0, Math.max(0, input.maxJobs));
  result.jobIds = candidates.map((job) => job.dedupeKey);

  const matches: Array<{ job: NormalisedAutomationJob; match: AutomationMatch }> = [];
  for (const job of candidates) {
    const match = await adapters.matching({ ...stage(input, "matching"), job });
    if (match.score >= input.matchThreshold && match.eligible) {
      matches.push({ job, match });
      result.matched += 1;
    }
  }

  const shortlisted = matches.slice(0, Math.max(0, input.maxDrafts));
  if (shortlisted.length === 0) {
    warnings.push("No jobs met the configured match threshold.");
    return result;
  }

  for (const item of shortlisted) {
    const generation = await adapters.generation({
      ...stage(input, "generation"),
      job: item.job,
      match: item.match,
    });
    if (generation.created) result.generated += 1;
    else if (generation.reason) warnings.push(generation.reason);
  }

  const qaByJob = new Map<
    string,
    { answered: number; legalPending: number; reasons?: string[] }
  >();
  for (const item of shortlisted) {
    const qa = await adapters.qa({ ...stage(input, "qa"), job: item.job });
    qaByJob.set(item.job.dedupeKey, qa);
    result.qa += qa.answered;
    if (qa.legalPending > 0) {
      warnings.push(
        `${qa.legalPending} legal/work-authorisation answer(s) remain awaiting explicit user confirmation.`,
      );
    }
    if (qa.reasons) warnings.push(...qa.reasons);
  }

  for (const item of shortlisted) {
    const eligibility = await adapters.eligibility({
      ...stage(input, "eligibility"),
      job: item.job,
      match: item.match,
      qa: qaByJob.get(item.job.dedupeKey) ?? { answered: 0, legalPending: 0 },
    });
    if (!eligibility.ok) {
      if (eligibility.reason) warnings.push(eligibility.reason);
      continue;
    }
    result.eligible += 1;

    if (!input.autoPrepare) {
      warnings.push("Automatic preparation is disabled; no package was created.");
      continue;
    }

    const preparation = await adapters.preparation({
      ...stage(input, "preparation"),
      job: item.job,
      match: item.match,
    });
    if (!preparation.applicationId) {
      if (preparation.reason) warnings.push(preparation.reason);
      continue;
    }
    result.prepared += 1;
    result.applicationIds.push(preparation.applicationId);

    const submission = await adapters.submission({
      ...stage(input, "submission"),
      job: item.job,
      applicationId: preparation.applicationId,
      mode: input.submissionMode,
    });
    if (submission.reason) warnings.push(submission.reason);
    if (submission.status === "submitted" || submission.status === "queued") {
      result.submitted += 1;
    }
  }

  return result;
}
