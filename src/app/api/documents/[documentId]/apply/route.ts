import { apiError, apiSuccess } from "@/lib/api-response";
import { applyApprovedFacts, currentUserId } from "@/lib/documents/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ documentId: string }> };

export async function POST(_request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { documentId } = await context.params;
    const result = await applyApprovedFacts(userId, documentId);
    return apiSuccess(result);
  } catch (error) {
    return apiError(error);
  }
}
