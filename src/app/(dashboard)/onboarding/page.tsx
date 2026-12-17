import type { Metadata } from "next";
import { OnboardingWizard } from "@/components/profile/onboarding-wizard";
import { PageHeader } from "@/components/common/page-header";

export const metadata: Metadata = { title: "Onboarding" };

export default function OnboardingPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Set up your workspace"
        description="Add your professional details and job preferences. You can edit everything later."
      />
      <OnboardingWizard />
    </div>
  );
}
