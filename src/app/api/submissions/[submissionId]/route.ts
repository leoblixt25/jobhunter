import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import { getSubmissionForUser } from "@/lib/submissions/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ submissionId: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { submissionId } = await context.params;
    return apiSuccess(await getSubmissionForUser(userId, submissionId));
  } catch (error) {
    return apiError(error);
  }
}
