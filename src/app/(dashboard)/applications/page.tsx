import type { Metadata } from "next";
import { ClipboardCheck } from "lucide-react";
import { ModulePlaceholder } from "@/components/common/module-placeholder";

export const metadata: Metadata = { title: "Applications" };

export default function ApplicationsPage() {
  return (
    <ModulePlaceholder
      title="Applications"
      description="Prepare tailored application packages, review drafts, and track submissions."
      icon={ClipboardCheck}
      plannedFeatures={[
        {
          title: "Application workspace",
          description:
            "Create a workspace per job with base CV, drafts, notes, and status.",
        },
        {
          title: "AI-assisted drafting",
          description:
            "Generate tailored CVs, cover letters, and question answers for review.",
        },
        {
          title: "Human approval gate",
          description:
            "Require explicit approval before any submission action is queued.",
        },
        {
          title: "Submission tracking",
          description:
            "Track draft, approved, submitted, interview, offer, and rejection states.",
        },
      ]}
    />
  );
}
