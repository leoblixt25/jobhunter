import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import {
  createSubmission,
  getApplicationDetail,
  prepareApplication,
} from "@/lib/submissions/service";
import { createSubmissionSchema } from "@/lib/validation/submission";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Context = { params: Promise<{ jobId: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { jobId } = await context.params;
    const prepared = await prepareApplication(userId, { jobId });
    return apiSuccess(await getApplicationDetail(userId, prepared.application.id));
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { jobId } = await context.params;
    const body = createSubmissionSchema.parse(await request.json());
    const prepared = await prepareApplication(userId, { jobId });
    const submission = await createSubmission(userId, prepared.application.id, body);
    return apiSuccess({ submission }, 201);
  } catch (error) {
    return apiError(error);
  }
}
