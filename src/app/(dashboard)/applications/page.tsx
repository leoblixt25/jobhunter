import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ClipboardCheck, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { listAnswers, listLibrary } from "@/lib/db/repositories/application-answers";
import { listApplications } from "@/lib/db/repositories/submissions";
import { listJobs } from "@/lib/db/repositories/jobs";
import { currentUserId } from "@/lib/documents/service";
import { jobSearchFiltersSchema } from "@/lib/jobs/types";

export const metadata: Metadata = { title: "Applications" };
export const dynamic = "force-dynamic";

export default async function ApplicationsPage() {
  const userId = await currentUserId();
  const [jobResult, library, applications] = await Promise.all([
    listJobs(userId, jobSearchFiltersSchema.parse({ limit: 100 })),
    listLibrary(userId),
    listApplications(userId),
  ]);
  const applicationByJob = new Map(applications.map((item) => [item.jobId, item]));
  const workspaces = await Promise.all(
    jobResult.jobs.map(async (job) => ({
      job,
      answers: await listAnswers(userId, job.id),
      application: applicationByJob.get(job.id) ?? null,
    })),
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Applications"
        description="Prepare grounded answers to application questions. Nothing is submitted from this workspace."
      />

      <Card>
        <CardContent className="text-muted-foreground flex items-center gap-2 py-3 text-xs">
          <ClipboardCheck className="h-3 w-3" aria-hidden="true" />
          {library.length} approved answers are available for reuse across jobs.
        </CardContent>
      </Card>

      {workspaces.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title="No saved jobs yet"
          description="Save a job from the Jobs page before preparing application answers."
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Job workspaces</CardTitle>
          </CardHeader>
          <CardContent className="divide-border divide-y">
            {workspaces.map(({ job, answers, application }) => {
              const approved = answers.filter(
                (answer) => answer.status === "approved",
              ).length;
              const pending = answers.filter(
                (answer) =>
                  answer.status === "draft" || answer.status === "needs_user_input",
              ).length;
              return (
                <div
                  key={job.id}
                  className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="truncate text-sm font-medium">
                      {job.title} · {job.employer}
                    </p>
                    <p className="text-muted-foreground truncate text-xs">
                      {job.applicationUrl}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {application ? (
                      <Badge variant="outline">{application.status}</Badge>
                    ) : null}
                    <Badge variant="success">{approved} approved</Badge>
                    {pending > 0 ? (
                      <Badge variant="warning">{pending} to review</Badge>
                    ) : null}
                    <Link
                      className="text-primary inline-flex items-center gap-1 text-sm font-medium underline underline-offset-4"
                      href={`/applications/${job.id}/questions`}
                    >
                      Open Q&A workspace
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                    <Link
                      className="text-primary inline-flex items-center gap-1 text-sm font-medium underline underline-offset-4"
                      href={`/applications/${job.id}/submit`}
                    >
                      Submission
                      <Send className="h-3 w-3" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
