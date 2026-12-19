import type { Metadata } from "next";
import Link from "next/link";
import { FileText } from "lucide-react";
import { CompletionCard } from "@/components/profile/completion-card";
import { DocumentList } from "@/components/documents/document-list";
import { DocumentUpload } from "@/components/documents/document-upload";
import { PageHeader } from "@/components/common/page-header";
import { currentUserId } from "@/lib/documents/service";
import {
  ensureProfileRecords,
  getPreferences,
  getProfile,
} from "@/lib/db/repositories/profile";
import { listDocuments } from "@/lib/db/repositories/documents";
import { calculateProfileCompletion } from "@/lib/profile-completion";
import { profileSchema } from "@/lib/validation/profile";

export const metadata: Metadata = { title: "Documents" };
export const dynamic = "force-dynamic";

export default async function DocumentsPage() {
  const userId = await currentUserId();
  await ensureProfileRecords(userId);

  const [documents, profile, preferences] = await Promise.all([
    listDocuments(userId),
    getProfile(userId),
    getPreferences(userId),
  ]);
  const completion = calculateProfileCompletion(
    profileSchema.parse(profile),
    preferences,
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Documents"
        description="Upload a CV, review AI-extracted facts, and approve them before they reach your profile."
      />
      <CompletionCard score={completion.score} missing={completion.missing} />
      <DocumentUpload />
      <DocumentList documents={documents} />
      <p className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
        <FileText className="h-3 w-3" aria-hidden="true" />
        Original files and generated drafts are private and user-scoped.{" "}
        <Link
          className="text-primary font-medium underline underline-offset-4"
          href="/documents/generate"
        >
          Generate a tailored document
        </Link>{" "}
        from approved career facts.
      </p>
    </div>
  );
}
