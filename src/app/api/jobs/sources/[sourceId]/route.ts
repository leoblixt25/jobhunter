import { z } from "zod";
import { apiError, apiSuccess } from "@/lib/api-response";
import { deleteSource, setSourceEnabled } from "@/lib/db/repositories/jobs";
import { currentUserId } from "@/lib/documents/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ sourceId: string }> };

export async function PATCH(request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { sourceId } = await context.params;
    const input = z.object({ enabled: z.boolean() }).parse(await request.json());
    const source = await setSourceEnabled(userId, sourceId, input.enabled);
    return apiSuccess({ source });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(_request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { sourceId } = await context.params;
    await deleteSource(userId, sourceId);
    return apiSuccess({ deleted: true });
  } catch (error) {
    return apiError(error);
  }
}
