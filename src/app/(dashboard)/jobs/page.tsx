import type { Metadata } from "next";
import { BriefcaseBusiness } from "lucide-react";
import { ModulePlaceholder } from "@/components/common/module-placeholder";

export const metadata: Metadata = { title: "Jobs" };

export default function JobsPage() {
  return (
    <ModulePlaceholder
      title="Jobs"
      description="Search, review, and manage job opportunities from authorized sources."
      icon={BriefcaseBusiness}
      plannedFeatures={[
        {
          title: "Saved searches",
          description: "Define reusable search filters and connector selections.",
        },
        {
          title: "Manual search runs",
          description:
            "Run on-demand searches through authorized, config-driven connectors.",
        },
        {
          title: "Normalized job results",
          description:
            "View deduplicated job listings with source attribution and freshness.",
        },
        {
          title: "User actions",
          description:
            "Save, hide, or mark jobs as not relevant to improve future matching.",
        },
      ]}
    />
  );
}
