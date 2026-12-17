import type { Metadata } from "next";
import { FileText } from "lucide-react";
import { ModulePlaceholder } from "@/components/common/module-placeholder";

export const metadata: Metadata = { title: "Documents" };

export default function DocumentsPage() {
  return (
    <ModulePlaceholder
      title="Documents"
      description="Upload CVs and manage AI-generated application documents."
      icon={FileText}
      plannedFeatures={[
        {
          title: "Secure CV uploads",
          description:
            "Upload PDF/DOCX files to user-scoped Cloud Storage with server-issued upload targets.",
        },
        {
          title: "Document versions",
          description:
            "Store base CVs and tailored document versions with metadata and provenance.",
        },
        {
          title: "Extraction status",
          description:
            "Track extraction/generation runs with clear status and retry options.",
        },
        {
          title: "Downloads & exports",
          description:
            "Download approved documents via short-lived, user-scoped signed URLs.",
        },
      ]}
    />
  );
}
