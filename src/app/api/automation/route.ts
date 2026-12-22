import { apiError, apiSuccess } from "@/lib/api-response";
import {
  currentUserId,
  getAutomationDashboard,
  updateAutomationSettings,
} from "@/lib/automation/service";
import { automationPreferencesSchema } from "@/lib/validation/automation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const userId = await currentUserId();
    return apiSuccess(await getAutomationDashboard(userId));
  } catch (error) {
    return apiError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const userId = await currentUserId();
    const body = automationPreferencesSchema.parse(await request.json());
    const settings = await updateAutomationSettings(userId, body);
    return apiSuccess({ settings });
  } catch (error) {
    return apiError(error);
  }
}
