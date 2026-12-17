import type { Metadata } from "next";
import { CalendarClock } from "lucide-react";
import { ModulePlaceholder } from "@/components/common/module-placeholder";

export const metadata: Metadata = { title: "Schedules" };

export default function SchedulesPage() {
  return (
    <ModulePlaceholder
      title="Schedules"
      description="Configure recurring job searches with hourly, daily, weekly, or monthly cadence."
      icon={CalendarClock}
      plannedFeatures={[
        {
          title: "Recurring schedules",
          description:
            "Support hourly, daily, weekly, and monthly schedules with timezone awareness.",
        },
        {
          title: "Idempotent runs",
          description:
            "Use deterministic run keys so retries do not create duplicate search executions.",
        },
        {
          title: "Pause and resume",
          description: "Control schedules without losing configuration or run history.",
        },
        {
          title: "Run history",
          description: "Inspect scheduled run outcomes, counts, and failures.",
        },
      ]}
    />
  );
}
