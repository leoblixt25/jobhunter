import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { SchedulesDashboard } from "@/components/automation/schedules-dashboard";

export const metadata: Metadata = { title: "Schedules" };

export default function SchedulesPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Schedules"
        description="Configure timezone-aware recurring discovery runs. Automation can prepare draft packages for review, but JobHunter never submits applications without explicit user confirmation."
      />
      <SchedulesDashboard />
    </div>
  );
}
