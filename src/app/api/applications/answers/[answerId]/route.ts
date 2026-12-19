import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import { editAnswer, getAnswerRecord } from "@/lib/applications/qa/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ answerId: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { answerId } = await context.params;
    return apiSuccess(await getAnswerRecord(userId, answerId));
  } catch (error) {
    return apiError(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { answerId } = await context.params;
    const body = (await request.json()) as unknown;
    return apiSuccess(await editAnswer(userId, answerId, body));
  } catch (error) {
    return apiError(error);
  }
}
