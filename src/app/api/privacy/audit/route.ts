import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import { listAuditEvents } from "@/lib/db/repositories/privacy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const userId = await currentUserId();
    const events = await listAuditEvents(userId, 100);
    return apiSuccess({ events });
  } catch (error) {
    return apiError(error);
  }
}
