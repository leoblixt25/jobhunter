import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { PrivacyControls } from "@/components/settings/privacy-controls";
import { SubmissionSettingsForm } from "@/components/settings/submission-settings-form";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Settings"
        description="Manage submission safety, privacy controls, and data-retention preferences. Manual approval remains the default."
      />
      <SubmissionSettingsForm />
      <PrivacyControls />
    </div>
  );
}
