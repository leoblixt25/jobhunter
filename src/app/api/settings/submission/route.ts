import { apiError, apiSuccess } from "@/lib/api-response";
import { requireVerifiedSessionUser } from "@/lib/auth/session";
import {
  ensureProfileRecords,
  getUserByFirebaseUid,
} from "@/lib/db/repositories/profile";
import { AppError } from "@/lib/errors";
import {
  getSubmissionSettingsForUser,
  updateSubmissionSettingsForUser,
} from "@/lib/submissions/service";
import { submissionSettingsSchema } from "@/lib/validation/submission";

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
    return apiSuccess({ settings: await getSubmissionSettingsForUser(userId) });
  } catch (error) {
    return apiError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const userId = await currentUserId();
    const body = submissionSettingsSchema.parse(await request.json());
    const settings = await updateSubmissionSettingsForUser(userId, body);
    return apiSuccess({ settings });
  } catch (error) {
    return apiError(error);
  }
}
