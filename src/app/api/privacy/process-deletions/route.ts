import { apiError, apiSuccess } from "@/lib/api-response";
import { assertInternalRequest } from "@/lib/internal-auth";
import { processPendingDeletionRequests } from "@/lib/privacy/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertInternalRequest(request);
    const body = (await request.json().catch(() => ({}))) as { limit?: number };
    const limit = typeof body.limit === "number" ? body.limit : 10;
    const summary = await processPendingDeletionRequests(limit);
    return apiSuccess(summary);
  } catch (error) {
    return apiError(error);
  }
}
