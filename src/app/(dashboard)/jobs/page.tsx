import type { Metadata } from "next";
import { BriefcaseBusiness } from "lucide-react";
import { PageHeader } from "@/components/common/page-header";
import { CompletionCard } from "@/components/profile/completion-card";
import { JobSearch, type JobDto } from "@/components/jobs/job-search";
import { SourceManager } from "@/components/jobs/source-manager";
import {
  ensureProfileRecords,
  getPreferences,
  getProfile,
} from "@/lib/db/repositories/profile";
import { listJobs, listSources } from "@/lib/db/repositories/jobs";
import { currentUserId } from "@/lib/documents/service";
import { calculateProfileCompletion } from "@/lib/profile-completion";
import { jobSearchFiltersSchema } from "@/lib/jobs/types";
import { profileSchema } from "@/lib/validation/profile";

export const metadata: Metadata = { title: "Jobs" };
export const dynamic = "force-dynamic";

export default async function JobsPage() {
  const userId = await currentUserId();
  await ensureProfileRecords(userId);
  const [sourceRows, result, profile, preferences] = await Promise.all([
    listSources(userId),
    listJobs(userId, jobSearchFiltersSchema.parse({})),
    getProfile(userId),
    getPreferences(userId),
  ]);

  const sources = sourceRows.map((source) => ({
    id: source.id,
    provider: source.provider,
    displayName: source.displayName,
    enabled: source.enabled,
    config: source.config,
    lastError: source.lastError,
    lastSyncedAt: source.lastSyncedAt?.toISOString() ?? null,
  }));

  const jobs: JobDto[] = result.jobs.map((job) => ({
    id: job.id,
    title: job.title,
    employer: job.employer,
    location: job.location,
    remoteStatus: job.remoteStatus,
    salaryText: job.salaryText,
    employmentType: job.employmentType,
    postedAt: job.postedAt,
    applicationUrl: job.applicationUrl,
    status: job.status,
    sourceId: job.sourceId,
    requiredSkills: job.requiredSkills,
    preferredSkills: job.preferredSkills,
    responsibilityCount: job.responsibilities.length,
  }));

  const completion = calculateProfileCompletion(
    profileSchema.parse(profile),
    preferences,
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Jobs"
        description="Discover jobs through authorised public APIs and user-approved feeds. All results are normalised and deduplicated before display."
        action={
          <BriefcaseBusiness
            className="text-muted-foreground h-5 w-5"
            aria-hidden="true"
          />
        }
      />
      <CompletionCard score={completion.score} missing={completion.missing} />
      <SourceManager sources={sources} />
      <JobSearch initialJobs={jobs} initialTotal={result.total} />
    </div>
  );
}
