import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { GenerationForm } from "@/components/documents/generation-form";
import {
  GenerationList,
  type GenerationListItem,
} from "@/components/documents/generation-list";
import { currentUserId } from "@/lib/documents/service";
import { listGenerations } from "@/lib/documents/generation/service";
import { listJobs } from "@/lib/db/repositories/jobs";
import { jobSearchFiltersSchema } from "@/lib/jobs/types";

export const metadata: Metadata = { title: "Generate documents" };
export const dynamic = "force-dynamic";

export default async function GenerateDocumentsPage() {
  const userId = await currentUserId();
  const [jobResult, generationResult] = await Promise.all([
    listJobs(userId, jobSearchFiltersSchema.parse({ limit: 100 })),
    listGenerations(userId, { limit: 50 }),
  ]);

  const items: GenerationListItem[] = generationResult.items.map((item) => ({
    id: item.id,
    jobTitle: item.jobTitle,
    jobEmployer: item.jobEmployer,
    artifactType: item.artifactType,
    language: item.language,
    templateId: item.templateId,
    version: item.version,
    status: item.status,
    origin: item.origin,
    model: item.model,
    sourceFactCount: item.sourceFactIds.length,
    createdAt: item.createdAt.toISOString(),
  }));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Generate documents"
        description="Select verified career facts for a job, review the draft, then approve or export it."
      />
      <GenerationForm
        jobs={jobResult.jobs.map((job) => ({
          id: job.id,
          title: job.title,
          employer: job.employer,
        }))}
      />
      <GenerationList items={items} />
    </div>
  );
}
