import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import { getJobMatch } from "@/lib/matching/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ jobId: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { jobId } = await context.params;
    return apiSuccess({ match: await getJobMatch(userId, jobId) });
  } catch (error) {
    return apiError(error);
  }
}
