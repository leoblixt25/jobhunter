import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId, runScheduleNow } from "@/lib/automation/service";
import { runScheduleSchema } from "@/lib/validation/automation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ scheduleId: string }> };

export async function POST(request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { scheduleId } = await context.params;
    const body = runScheduleSchema.parse(await request.json().catch(() => ({})));
    const scheduledFor = body.scheduledFor ? new Date(body.scheduledFor) : new Date();
    const result = await runScheduleNow(userId, scheduleId, scheduledFor);
    return apiSuccess(result);
  } catch (error) {
    return apiError(error);
  }
}
