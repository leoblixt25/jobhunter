import "server-only";

import { getTaskResult } from "@/lib/db/repositories/automation";
import { stageIdempotencyKey } from "@/lib/automation/state-machine";
import type {
  AutomationAdapters,
  AutomationMatch,
  AutomationPipelineInput,
  DiscoveredJob,
  NormalisedAutomationJob,
} from "@/lib/automation/types";
import type { AutomationTaskType } from "@/lib/validation/automation";

type QaResult = {
  jobId?: string;
  answered: number;
  legalPending: number;
  reasons?: string[];
};

type PreparationResult = {
  jobId?: string;
  applicationId?: string;
  reason?: string;
};

type SubmissionResult = {
  applicationId?: string;
  status: "skipped" | "queued" | "submitted" | "needs_user_action";
  reason?: string;
};

export type AutomationStageOutput = {
  stats: Record<string, number>;
  result: Record<string, unknown>;
  warnings: string[];
};

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function keyFor(input: AutomationPipelineInput, taskType: AutomationTaskType): string {
  return stageIdempotencyKey(input.runId, taskType);
}

function warningsFrom(result: Record<string, unknown>): string[] {
  return asArray<string>(result.warnings);
}

/** Executes one persisted queue task and returns data for downstream stages. */
export async function executeAutomationStage(
  input: AutomationPipelineInput,
  taskType: AutomationTaskType,
  adapters: AutomationAdapters,
): Promise<AutomationStageOutput> {
  const idempotency = {
    runId: input.runId,
    taskType,
    key: keyFor(input, taskType),
  };
  const warnings: string[] = [];

  if (taskType === "discovery") {
    const jobs = await adapters.discovery({ ...input, ...idempotency });
    return {
      stats: { discovered: jobs.length },
      result: { jobs },
      warnings,
    };
  }

  if (taskType === "normalisation") {
    const discovery = await getTaskResult(input.runId, "discovery");
    const jobs = await adapters.normalisation({
      ...idempotency,
      jobs: asArray<DiscoveredJob>(discovery.jobs),
    });
    return {
      stats: { normalised: jobs.length },
      result: { jobs },
      warnings,
    };
  }

  if (taskType === "dedupe") {
    const normalisation = await getTaskResult(input.runId, "normalisation");
    const { jobs, duplicates } = await adapters.dedupe({
      ...idempotency,
      jobs: asArray<NormalisedAutomationJob>(normalisation.jobs),
    });
    return {
      stats: { deduped: jobs.length, duplicates },
      result: { jobs, duplicates },
      warnings,
    };
  }

  const dedupe = await getTaskResult(input.runId, "dedupe");
  const candidates = asArray<NormalisedAutomationJob>(dedupe.jobs).slice(
    0,
    input.maxJobs,
  );

  if (taskType === "matching") {
    const matches: Array<{ job: NormalisedAutomationJob; match: AutomationMatch }> = [];
    for (const job of candidates) {
      const match = await adapters.matching({ ...idempotency, job });
      if (match.score >= input.matchThreshold && match.eligible)
        matches.push({ job, match });
    }
    return {
      stats: { matched: matches.length, candidates: candidates.length },
      result: { matches },
      warnings,
    };
  }

  const matching = await getTaskResult(input.runId, "matching");
  const matches = asArray<{ job: NormalisedAutomationJob; match: AutomationMatch }>(
    matching.matches,
  ).slice(0, input.maxDrafts);

  if (taskType === "generation") {
    let created = 0;
    for (const item of matches) {
      const outcome = await adapters.generation({
        ...idempotency,
        job: item.job,
        match: item.match,
      });
      if (outcome.created) created += 1;
      if (outcome.reason) warnings.push(outcome.reason);
    }
    return { stats: { generated: created }, result: { generated: created }, warnings };
  }

  if (taskType === "qa") {
    const qaResults: QaResult[] = [];
    let answered = 0;
    let legalPending = 0;
    for (const item of matches) {
      const outcome = await adapters.qa({ ...idempotency, job: item.job });
      qaResults.push({ jobId: item.job.jobId, ...outcome });
      answered += outcome.answered;
      legalPending += outcome.legalPending;
      if (outcome.reasons) warnings.push(...outcome.reasons);
    }
    return {
      stats: { qaAnswered: answered, legalPending },
      result: { qaResults, answered, legalPending },
      warnings,
    };
  }

  if (taskType === "eligibility") {
    const qa = await getTaskResult(input.runId, "qa");
    const qaResults = asArray<QaResult>(qa.qaResults);
    const eligible: Array<{ job: NormalisedAutomationJob; match: AutomationMatch }> = [];
    for (const item of matches) {
      const qaResult = qaResults.find((entry) => entry.jobId === item.job.jobId) ?? {
        answered: 0,
        legalPending: 0,
      };
      const outcome = await adapters.eligibility({
        ...idempotency,
        job: item.job,
        match: item.match,
        qa: qaResult,
      });
      if (outcome.ok) eligible.push(item);
      else if (outcome.reason) warnings.push(outcome.reason);
    }
    return {
      stats: { eligible: eligible.length },
      result: { eligible },
      warnings,
    };
  }

  if (taskType === "preparation") {
    if (!input.autoPrepare) {
      const reason = "Automatic preparation is disabled; packages are not created.";
      warnings.push(reason);
      return { stats: { prepared: 0 }, result: { prepared: [], reason }, warnings };
    }
    const eligibility = await getTaskResult(input.runId, "eligibility");
    const eligible = asArray<{ job: NormalisedAutomationJob; match: AutomationMatch }>(
      eligibility.eligible,
    );
    const prepared: PreparationResult[] = [];
    for (const item of eligible) {
      const outcome = await adapters.preparation({
        ...idempotency,
        job: item.job,
        match: item.match,
      });
      if (outcome.applicationId) {
        prepared.push({ jobId: item.job.jobId, applicationId: outcome.applicationId });
      } else if (outcome.reason) {
        warnings.push(outcome.reason);
      }
    }
    return {
      stats: { prepared: prepared.length },
      result: { prepared },
      warnings,
    };
  }

  const preparation = await getTaskResult(input.runId, "preparation");
  const prepared = asArray<PreparationResult>(preparation.prepared);
  if (input.submissionMode !== "assisted") {
    const reason = "Automatic submission is off; no submission package was queued.";
    warnings.push(reason);
    return { stats: { submitted: 0 }, result: { submissions: [], reason }, warnings };
  }
  const submissions: SubmissionResult[] = [];
  let submitted = 0;
  for (const item of prepared) {
    if (!item.applicationId || !item.jobId) continue;
    const job = candidates.find((candidate) => candidate.jobId === item.jobId);
    if (!job) continue;
    const outcome = await adapters.submission({
      ...idempotency,
      job,
      applicationId: item.applicationId,
      mode: input.submissionMode,
    });
    submissions.push({ applicationId: item.applicationId, ...outcome });
    if (outcome.status === "submitted" || outcome.status === "queued") submitted += 1;
    if (outcome.reason) warnings.push(outcome.reason);
  }
  return {
    stats: { submitted },
    result: { submissions, submitted },
    warnings: [...warnings, ...warningsFrom(preparation)],
  };
}
