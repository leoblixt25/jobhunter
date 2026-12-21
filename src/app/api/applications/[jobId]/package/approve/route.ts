import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import { approveApplicationPackage, prepareApplication } from "@/lib/submissions/service";
import { approvePackageSchema } from "@/lib/validation/submission";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ jobId: string }> };

export async function POST(request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { jobId } = await context.params;
    const body = approvePackageSchema.parse(await request.json());
    const prepared = await prepareApplication(userId, { jobId });
    const application = await approveApplicationPackage(
      userId,
      prepared.application.id,
      body,
    );
    return apiSuccess({ application });
  } catch (error) {
    return apiError(error);
  }
}
