import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import { approveGeneratedDocument } from "@/lib/documents/generation/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ generationId: string }> };

export async function POST(_request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { generationId } = await context.params;
    return apiSuccess(await approveGeneratedDocument(userId, generationId));
  } catch (error) {
    return apiError(error);
  }
}
