import { apiError, apiSuccess } from "@/lib/api-response";
import { requireVerifiedSessionUser } from "@/lib/auth/session";
import {
  ensureProfileRecords,
  getPreferences,
  getUserByFirebaseUid,
  savePreferences,
} from "@/lib/db/repositories/profile";
import { AppError } from "@/lib/errors";
import { jobPreferencesSchema } from "@/lib/validation/profile";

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
    return apiSuccess({ preferences: await getPreferences(userId) });
  } catch (error) {
    return apiError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const userId = await currentUserId();
    const body = (await request.json()) as Record<string, unknown>;
    const input = jobPreferencesSchema.parse(body.preferences ?? body);
    const preferences = await savePreferences(
      userId,
      input,
      body.completeOnboarding === true,
    );
    return apiSuccess({ preferences });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE() {
  try {
    const userId = await currentUserId();
    const preferences = await savePreferences(userId, {
      desiredTitles: [],
      desiredLocations: [],
      remoteMode: "any",
      employmentTypes: [],
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: null,
      excludedCompanies: [],
      excludedKeywords: [],
      matching: {
        recommendedScore: 65,
        strongScore: 80,
        weights: {
          skills: 30,
          experience: 20,
          responsibilities: 10,
          industry: 5,
          seniority: 5,
          location: 10,
          remote: 5,
          salary: 10,
          languages: 3,
          workAuthorization: 2,
        },
      },
    });
    return apiSuccess({ preferences, cleared: true });
  } catch (error) {
    return apiError(error);
  }
}
