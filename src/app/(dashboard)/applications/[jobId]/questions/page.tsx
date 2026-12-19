import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import {
  QuestionWorkspace,
  type AnswerDto,
  type LibraryDto,
} from "@/components/applications/question-workspace";
import { listAnswerRecords, listLibraryEntries } from "@/lib/applications/qa/service";
import { getJob } from "@/lib/db/repositories/jobs";
import { currentUserId } from "@/lib/documents/service";
import { AppError } from "@/lib/errors";

export const metadata: Metadata = { title: "Application Q&A" };
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ jobId: string }> };

export default async function ApplicationQuestionsPage({ params }: Props) {
  const { jobId } = await params;
  const userId = await currentUserId();

  let job;
  try {
    job = await getJob(userId, jobId);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") notFound();
    throw error;
  }

  const [answers, library] = await Promise.all([
    listAnswerRecords(userId, jobId),
    listLibraryEntries(userId),
  ]);

  const answerDtos: AnswerDto[] = answers.map((answer) => ({
    id: answer.id,
    questionText: answer.questionText,
    category: answer.category,
    status: answer.status,
    origin: answer.origin,
    version: answer.version,
    content: answer.content,
    confidence: answer.confidence,
    needsUserInput: answer.needsUserInput,
    legalSignificance: answer.legalSignificance,
    warnings: answer.warnings,
    sourceFacts: answer.sourceFacts,
    createdAt: answer.createdAt.toISOString(),
  }));

  const libraryDtos: LibraryDto[] = library.map((entry) => ({
    id: entry.id,
    questionText: entry.questionText,
    answerText: entry.answerText,
    category: entry.category,
    useCount: entry.useCount,
  }));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Application Q&A"
        description={`Grounded answers for ${job.title} at ${job.employer}. Review and approve before use.`}
        action={
          <Link
            className="text-primary text-sm font-medium underline underline-offset-4"
            href="/applications"
          >
            All workspaces
          </Link>
        }
      />
      <QuestionWorkspace
        jobId={job.id}
        initialAnswers={answerDtos}
        library={libraryDtos}
      />
    </div>
  );
}
