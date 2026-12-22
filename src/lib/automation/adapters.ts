import "server-only";

import { getServerEnv } from "@/env";
import type {
  AutomationAdapters,
  DiscoveredJob,
  NormalisedAutomationJob,
} from "@/lib/automation/types";
import { generateAnswer } from "@/lib/applications/qa/service";
import { listVerifiedFacts } from "@/lib/db/repositories/documents";
import { logAutomationEvent } from "@/lib/db/repositories/automation";
import { generateDocument } from "@/lib/documents/generation/service";
import { AppError } from "@/lib/errors";
import { makeJobDedupeKey } from "@/lib/jobs/normalise";
import { runJobSearch } from "@/lib/jobs/service";
import { scoreStoredJob } from "@/lib/matching/service";
import {
  createSubmission,
  executeSubmission,
  prepareApplication,
} from "@/lib/submissions/service";

function safeError(error: unknown): { code: string; message: string } {
  if (error instanceof AppError) return { code: error.code, message: error.message };
  return { code: "UPSTREAM_ERROR", message: "Automation stage failed." };
}

function toNormalised(job: DiscoveredJob): NormalisedAutomationJob {
  return {
    ...job,
    dedupeKey: makeJobDedupeKey(job.sourceIdentifier, job.applicationUrl, job.sourceId),
    normalised: true,
  };
}

/** Production adapters. They only use documented, authorized integrations. */
export function createAutomationAdapters(userId: string): AutomationAdapters {
  return {
    async discovery(input) {
      const result = await runJobSearch(userId, input.filters, {
        sourceIds: input.sourceIds,
        checkExpired: true,
      });
      if (result.warnings.length > 0) {
        await logAutomationEvent({
          userId,
          eventType: "automation.discovery_warnings",
          metadata: { key: input.key, warnings: result.warnings },
        });
      }
      return result.jobs.map((job) => ({
        jobId: job.id,
        sourceId: job.sourceId,
        sourceIdentifier: job.sourceIdentifier,
        title: job.title,
        employer: job.employer,
        description: job.description,
        applicationUrl: job.applicationUrl,
        requiredSkills: job.requiredSkills,
        responsibilities: job.responsibilities,
      }));
    },
    async normalisation(input) {
      return input.jobs.map(toNormalised);
    },
    async dedupe(input) {
      const seen = new Set<string>();
      const jobs: NormalisedAutomationJob[] = [];
      let duplicates = 0;
      for (const job of input.jobs) {
        if (seen.has(job.dedupeKey)) {
          duplicates += 1;
          continue;
        }
        seen.add(job.dedupeKey);
        jobs.push(job);
      }
      return { jobs, duplicates };
    },
    async matching(input) {
      if (!input.job.jobId)
        throw new AppError("INTERNAL_ERROR", "Job was not persisted.");
      const { match } = await scoreStoredJob(userId, input.job.jobId);
      const eligible = !match.mandatoryChecks.some((check) => check.status === "missing");
      return {
        jobId: input.job.jobId,
        score: match.overallScore,
        eligible,
        reasons: match.reasons.map((check) => check.reason),
      };
    },
    async generation(input) {
      if (!getServerEnv().GEMINI_API_KEY) {
        return { created: false, reason: "AI generation is not configured." };
      }
      if (!input.job.jobId) return { created: false, reason: "Job was not persisted." };
      try {
        await generateDocument(userId, {
          jobId: input.job.jobId,
          artifactType: "cv",
          language: "en",
          templateId: "standard",
          force: false,
        });
        return { created: true };
      } catch (error) {
        const { code, message } = safeError(error);
        if (code === "PRECONDITION_FAILED" || code === "UPSTREAM_ERROR") {
          return { created: false, reason: message };
        }
        throw error;
      }
    },
    async qa(input) {
      if (!getServerEnv().GEMINI_API_KEY) {
        return {
          answered: 0,
          legalPending: 0,
          reasons: ["AI question answering is not configured."],
        };
      }
      if (!input.job.jobId) {
        return { answered: 0, legalPending: 0, reasons: ["Job was not persisted."] };
      }
      const answer = await generateAnswer(userId, input.job.jobId, {
        question: {
          text: `Why are you interested in the ${input.job.title} role at ${input.job.employer}?`,
        },
        force: false,
      });
      return {
        answered: 1,
        legalPending: answer.legalSignificance && answer.status !== "approved" ? 1 : 0,
      };
    },
    async eligibility(input) {
      if (!input.match.eligible)
        return { ok: false, reason: "Required qualifications are missing." };
      if (input.qa.legalPending > 0) {
        return { ok: false, reason: "Legal attestation is awaiting user confirmation." };
      }
      const facts = await listVerifiedFacts(userId);
      if (facts.length === 0) {
        return { ok: false, reason: "No verified career facts are available." };
      }
      return { ok: true };
    },
    async preparation(input) {
      if (!input.job.jobId) return { reason: "Job was not persisted." };
      try {
        const prepared = await prepareApplication(userId, { jobId: input.job.jobId });
        return { applicationId: prepared.application.id };
      } catch (error) {
        const { code, message } = safeError(error);
        if (code === "PRECONDITION_FAILED") return { reason: message };
        throw error;
      }
    },
    async submission(input) {
      if (input.mode !== "assisted") {
        return { status: "skipped", reason: "Automatic direct submission is disabled." };
      }
      if (!getServerEnv().SUBMISSION_PROVIDER) {
        return { status: "skipped", reason: "No submission provider is configured." };
      }
      try {
        const submission = await createSubmission(userId, input.applicationId, {
          mode: "assisted",
          confirm: true,
          legalAttestationConfirmations: [],
        });
        await executeSubmission(userId, submission.submission.id);
        return {
          status: "needs_user_action",
          reason:
            "JobHunter did not submit this application. Review and submit it manually.",
        };
      } catch (error) {
        const { code, message } = safeError(error);
        if (code === "PRECONDITION_FAILED") {
          return { status: "skipped", reason: message };
        }
        throw error;
      }
    },
  };
}
