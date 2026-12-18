import { apiError, apiSuccess } from "@/lib/api-response";
import {
  getDocument,
  getLatestExtraction,
  listFactsForDocument,
} from "@/lib/db/repositories/documents";
import { currentUserId, deleteCvDocument } from "@/lib/documents/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ documentId: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { documentId } = await context.params;
    const document = await getDocument(userId, documentId);
    const [extraction, facts] = await Promise.all([
      getLatestExtraction(userId, documentId),
      listFactsForDocument(userId, documentId),
    ]);
    return apiSuccess({ document, extraction, facts });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(_request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { documentId } = await context.params;
    await deleteCvDocument(userId, documentId);
    return apiSuccess({ deleted: true });
  } catch (error) {
    return apiError(error);
  }
}
