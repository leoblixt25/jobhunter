import type { Metadata } from "next";
import { Link2 } from "lucide-react";
import { ModulePlaceholder } from "@/components/common/module-placeholder";

export const metadata: Metadata = { title: "Integrations" };

export default function IntegrationsPage() {
  return (
    <ModulePlaceholder
      title="Integrations"
      description="Manage authorized job source and submission connectors."
      icon={Link2}
      plannedFeatures={[
        {
          title: "Connector configuration",
          description:
            "Configure documented, authorized connectors with validated settings.",
        },
        {
          title: "Secret references",
          description:
            "Store credentials as secret references only; never expose raw secrets to the client.",
        },
        {
          title: "Health checks",
          description: "Test connector availability and permissions before use.",
        },
        {
          title: "Assisted fallback",
          description:
            "Use assisted submission packages when direct authorized submission is unavailable.",
        },
      ]}
    />
  );
}
