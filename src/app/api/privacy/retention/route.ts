import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import {
  getPrivacyOverview,
  updateRetentionSettingsForUser,
} from "@/lib/privacy/service";
import { retentionSettingsSchema } from "@/lib/validation/privacy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const userId = await currentUserId();
    const { retention } = await getPrivacyOverview(userId);
    return apiSuccess({ settings: retention });
  } catch (error) {
    return apiError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const userId = await currentUserId();
    const body = retentionSettingsSchema.parse(await request.json());
    const settings = await updateRetentionSettingsForUser(userId, body);
    return apiSuccess({ settings });
  } catch (error) {
    return apiError(error);
  }
}
