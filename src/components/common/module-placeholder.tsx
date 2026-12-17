import type { LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";

type PlannedFeature = {
  title: string;
  description: string;
};

type ModulePlaceholderProps = {
  title: string;
  description: string;
  icon: LucideIcon;
  plannedFeatures: PlannedFeature[];
  phaseLabel?: string;
};

export function ModulePlaceholder({
  title,
  description,
  icon,
  plannedFeatures,
  phaseLabel = "Planned module",
}: ModulePlaceholderProps) {
  return (
    <div className="space-y-6">
      <PageHeader
        title={title}
        description={description}
        action={<Badge variant="secondary">{phaseLabel}</Badge>}
      />

      <EmptyState
        icon={icon}
        title={`${title} is not implemented yet`}
        description="This page is a Phase 1 placeholder. No fake production data or actions are connected here."
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Planned in upcoming phases</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-3 sm:grid-cols-2">
            {plannedFeatures.map((feature) => (
              <li
                key={feature.title}
                className="border-border bg-muted/30 rounded-lg border p-4"
              >
                <p className="text-foreground text-sm font-medium">{feature.title}</p>
                <p className="text-muted-foreground mt-1 text-sm">
                  {feature.description}
                </p>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
