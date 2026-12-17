import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { ModulePlaceholder } from "@/components/common/module-placeholder";

export const metadata: Metadata = { title: "Audit Log" };

export default function AuditPage() {
  return (
    <ModulePlaceholder
      title="Audit Log"
      description="Review important account and application activity for transparency and support."
      icon={ShieldCheck}
      plannedFeatures={[
        {
          title: "Immutable activity trail",
          description:
            "Record key events such as profile changes, AI generations, approvals, and submissions.",
        },
        {
          title: "User-visible history",
          description: "Let users inspect what happened and when for their own account.",
        },
        {
          title: "Security-relevant events",
          description:
            "Track sign-in, connector, and permission-related events with safe metadata.",
        },
        {
          title: "Filtered views",
          description: "Filter audit events by entity type, date, and action.",
        },
      ]}
    />
  );
}
