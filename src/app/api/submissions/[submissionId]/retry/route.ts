import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import { retrySubmission } from "@/lib/submissions/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Context = { params: Promise<{ submissionId: string }> };

export async function POST(request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { submissionId } = await context.params;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return apiSuccess(await retrySubmission(userId, submissionId, body));
  } catch (error) {
    return apiError(error);
  }
}
