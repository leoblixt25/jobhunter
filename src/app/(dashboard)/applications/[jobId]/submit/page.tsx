import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { SubmissionWorkspace } from "@/components/applications/submission-workspace";
import { prepareApplication, getApplicationDetail } from "@/lib/submissions/service";
import { listAnswerRecords } from "@/lib/applications/qa/service";
import { getJob } from "@/lib/db/repositories/jobs";
import { currentUserId } from "@/lib/documents/service";
import { AppError } from "@/lib/errors";

export const metadata: Metadata = { title: "Submit application" };
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ jobId: string }> };

export default async function ApplicationSubmitPage({ params }: Props) {
  const { jobId } = await params;
  const userId = await currentUserId();

  let job;
  try {
    job = await getJob(userId, jobId);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") notFound();
    throw error;
  }

  const prepared = await prepareApplication(userId, { jobId });
  const [detail, answers] = await Promise.all([
    getApplicationDetail(userId, prepared.application.id),
    listAnswerRecords(userId, jobId),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Application submission"
        description={`Prepare, approve, and submit ${job.title} at ${job.employer}.`}
        action={
          <div className="flex gap-4 text-sm font-medium">
            <Link
              className="text-primary underline underline-offset-4"
              href={`/applications/${job.id}/questions`}
            >
              Q&amp;A
            </Link>
            <Link
              className="text-primary underline underline-offset-4"
              href="/applications"
            >
              Applications
            </Link>
          </div>
        }
      />
      <SubmissionWorkspace
        jobId={job.id}
        initial={JSON.parse(JSON.stringify(detail)) as typeof detail}
        approvedAnswers={answers
          .filter((answer) => answer.status === "approved")
          .map((answer) => ({
            id: answer.id,
            questionText: answer.questionText,
            legalSignificance: answer.legalSignificance,
          }))}
      />
    </div>
  );
}
