import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import { getDeletionRequestForUser } from "@/lib/privacy/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ requestId: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { requestId } = await context.params;
    const deletionRequest = await getDeletionRequestForUser(userId, requestId);
    return apiSuccess({ request: deletionRequest });
  } catch (error) {
    return apiError(error);
  }
}
