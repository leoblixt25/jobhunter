import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import { approveAnswer } from "@/lib/applications/qa/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ answerId: string }> };

export async function POST(request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { answerId } = await context.params;
    const body = (await request.json().catch(() => ({}))) as unknown;
    return apiSuccess(await approveAnswer(userId, answerId, body));
  } catch (error) {
    return apiError(error);
  }
}
