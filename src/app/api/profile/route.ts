import { apiError, apiSuccess } from "@/lib/api-response";
import { requireVerifiedSessionUser } from "@/lib/auth/session";
import {
  clearProfileData,
  ensureProfileRecords,
  getProfile,
  getUserByFirebaseUid,
  saveProfile,
} from "@/lib/db/repositories/profile";
import { AppError } from "@/lib/errors";
import { calculateProfileCompletion } from "@/lib/profile-completion";
import { profileSchema } from "@/lib/validation/profile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function currentUserId() {
  const session = await requireVerifiedSessionUser();
  const user = await getUserByFirebaseUid(session.uid);
  if (!user) throw new AppError("NOT_FOUND", "User record not found.");
  await ensureProfileRecords(user.id);
  return user.id;
}

export async function GET() {
  try {
    const userId = await currentUserId();
    const profile = await getProfile(userId);
    return apiSuccess({
      profile,
      completion: calculateProfileCompletion(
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
        null,
      ),
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const userId = await currentUserId();
    const input = profileSchema.parse(await request.json());
    const score = calculateProfileCompletion(input).score;
    const profile = await saveProfile(userId, input, score);
    return apiSuccess({ profile, completion: { score } });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE() {
  try {
    const userId = await currentUserId();
    await clearProfileData(userId);
    return apiSuccess({ cleared: true });
  } catch (error) {
    return apiError(error);
  }
}
