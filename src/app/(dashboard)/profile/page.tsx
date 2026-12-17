import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { ClearProfileButton } from "@/components/profile/clear-profile-button";
import { CompletionCard } from "@/components/profile/completion-card";
import { PreferencesForm } from "@/components/profile/preferences-form";
import { ProfileEditor } from "@/components/profile/profile-editor";
import { calculateProfileCompletion } from "@/lib/profile-completion";
import { profileSchema } from "@/lib/validation/profile";
import { requireVerifiedSessionUser } from "@/lib/auth/session";
import {
  getPreferences,
  getProfile,
  getUserByFirebaseUid,
} from "@/lib/db/repositories/profile";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const session = await requireVerifiedSessionUser();
  const user = await getUserByFirebaseUid(session.uid);
  if (!user) notFound();

  const profile = await getProfile(user.id);
  const preferences = await getPreferences(user.id);
  const completion = calculateProfileCompletion(
    profileSchema.parse({
      headline: profile.headline,
      summary: profile.summary,
      phone: profile.phone,
      locationText: profile.locationText,
      countryCode: profile.countryCode,
      linkedinUrl: profile.linkedinUrl,
      portfolioUrl: profile.portfolioUrl,
      workExperience: profile.workExperience,
      education: profile.education,
      skills: profile.skills,
      languages: profile.languages,
      workAuthorization: profile.workAuthorization,
    }),
    preferences,
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Profile"
        description="Manage your professional details, job preferences, languages, and work authorisation."
      />
      <CompletionCard score={completion.score} missing={completion.missing} />
      <ProfileEditor />
      <PreferencesForm />
      <ClearProfileButton />
    </div>
  );
}
