import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import {
  assertExportFormat,
  exportGeneratedDocument,
} from "@/lib/documents/generation/export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Context = { params: Promise<{ generationId: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { generationId } = await context.params;
    const url = new URL(request.url);
    const format = assertExportFormat(url.searchParams.get("format") ?? "pdf");
    return apiSuccess(await exportGeneratedDocument(userId, generationId, format));
  } catch (error) {
    return apiError(error);
  }
}
