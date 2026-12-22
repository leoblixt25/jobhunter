import { apiError, apiSuccess } from "@/lib/api-response";
import {
  currentUserId,
  deleteAutomationSchedule,
  updateAutomationSchedule,
} from "@/lib/automation/service";
import { updateScheduleSchema } from "@/lib/validation/automation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ scheduleId: string }> };

export async function PATCH(request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { scheduleId } = await context.params;
    const body = updateScheduleSchema.parse(await request.json());
    const schedule = await updateAutomationSchedule(userId, scheduleId, body);
    return apiSuccess({ schedule });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(_request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { scheduleId } = await context.params;
    await deleteAutomationSchedule(userId, scheduleId);
    return apiSuccess({ deleted: true });
  } catch (error) {
    return apiError(error);
  }
}
