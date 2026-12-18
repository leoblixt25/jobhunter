import { apiError, apiSuccess } from "@/lib/api-response";
import { getDocument } from "@/lib/db/repositories/documents";
import { currentUserId } from "@/lib/documents/service";
import { getDocumentDownloadUrl } from "@/lib/documents/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ documentId: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { documentId } = await context.params;
    const document = await getDocument(userId, documentId);
    const url = await getDocumentDownloadUrl(userId, document.storagePath);
    return apiSuccess({
      url,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    });
  } catch (error) {
    return apiError(error);
  }
}
