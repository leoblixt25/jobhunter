import { apiError, apiSuccess } from "@/lib/api-response";
import { createAutomationSchedule, currentUserId } from "@/lib/automation/service";
import { createScheduleSchema } from "@/lib/validation/automation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const userId = await currentUserId();
    const body = createScheduleSchema.parse(await request.json());
    const schedule = await createAutomationSchedule(userId, body);
    return apiSuccess({ schedule }, 201);
  } catch (error) {
    return apiError(error);
  }
}
