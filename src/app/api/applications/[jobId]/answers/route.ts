import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import { generateAnswer, listAnswerRecords } from "@/lib/applications/qa/service";
import { generateAnswerRequestSchema } from "@/lib/validation/application-qa";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Context = { params: Promise<{ jobId: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { jobId } = await context.params;
    return apiSuccess(await listAnswerRecords(userId, jobId));
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { jobId } = await context.params;
    const body = generateAnswerRequestSchema.parse(await request.json());
    return apiSuccess(await generateAnswer(userId, jobId, body), 201);
  } catch (error) {
    return apiError(error);
  }
}
