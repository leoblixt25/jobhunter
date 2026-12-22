import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId, resumeAutomationSchedule } from "@/lib/automation/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ scheduleId: string }> };

export async function POST(_request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { scheduleId } = await context.params;
    const schedule = await resumeAutomationSchedule(userId, scheduleId);
    return apiSuccess({ schedule });
  } catch (error) {
    return apiError(error);
  }
}
