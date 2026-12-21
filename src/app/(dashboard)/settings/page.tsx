import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { SubmissionSettingsForm } from "@/components/settings/submission-settings-form";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Settings"
        description="Manage submission safety controls. Manual approval remains the default."
      />
      <SubmissionSettingsForm />
    </div>
  );
}
