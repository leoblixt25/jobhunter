import { apiError, apiSuccess } from "@/lib/api-response";
import { requireVerifiedSessionUser } from "@/lib/auth/session";
import {
  ensureProfileRecords,
  getPreferences,
  getProfile,
  getUserByFirebaseUid,
} from "@/lib/db/repositories/profile";
import { calculateProfileCompletion } from "@/lib/profile-completion";
import { profileSchema } from "@/lib/validation/profile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireVerifiedSessionUser();
    let user = await getUserByFirebaseUid(session.uid);

    if (!user) {
      user = await (
        await import("@/lib/db/repositories/profile")
      ).upsertUser({
        firebaseUid: session.uid,
        email: session.email ?? "",
        displayName: session.name,
        photoUrl: session.picture,
      });
    }
    await ensureProfileRecords(user.id);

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

    return apiSuccess({
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        photoUrl: user.photoUrl,
        emailVerified: session.emailVerified,
      },
      profile,
      preferences,
      completion,
      onboardingCompleted: Boolean(preferences.onboardingCompletedAt),
    });
  } catch (error) {
    return apiError(error);
  }
}
