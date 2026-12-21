import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import { getApplicationSnapshot, prepareApplication } from "@/lib/submissions/service";
import { prepareApplicationSchema } from "@/lib/validation/submission";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Context = { params: Promise<{ jobId: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { jobId } = await context.params;
    const prepared = await prepareApplication(userId, { jobId });
    const result = await getApplicationSnapshot(userId, prepared.application.id);
    return apiSuccess(result);
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { jobId } = await context.params;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const input = prepareApplicationSchema.parse({ ...body, jobId });
    const prepared = await prepareApplication(userId, input);
    const result = await getApplicationSnapshot(userId, prepared.application.id);
    return apiSuccess(result, 201);
  } catch (error) {
    return apiError(error);
  }
}
