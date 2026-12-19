import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import {
  editGeneratedDocument,
  getGeneratedGeneration,
} from "@/lib/documents/generation/service";
import { updateGeneratedDocumentSchema } from "@/lib/validation/document-generation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ generationId: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { generationId } = await context.params;
    return apiSuccess(await getGeneratedGeneration(userId, generationId));
  } catch (error) {
    return apiError(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { generationId } = await context.params;
    const body = updateGeneratedDocumentSchema.parse(await request.json());
    return apiSuccess(await editGeneratedDocument(userId, generationId, body.content));
  } catch (error) {
    return apiError(error);
  }
}
