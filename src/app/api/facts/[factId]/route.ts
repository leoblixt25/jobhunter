import { apiError, apiSuccess } from "@/lib/api-response";
import { updateFact, deleteFact } from "@/lib/db/repositories/documents";
import { factEditSchema } from "@/lib/career/fact-schema";
import { AppError } from "@/lib/errors";
import { currentUserId } from "@/lib/documents/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ factId: string }> };

export async function PATCH(request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { factId } = await context.params;
    const body = (await request.json()) as Record<string, unknown>;
    const input = factEditSchema.parse(body);
    if (input.decision === "confirm" && input.description !== undefined) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Approve the fact first, then edit it if needed.",
      );
    }
    const fact = await updateFact(userId, factId, input);
    return apiSuccess({ fact });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(_request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { factId } = await context.params;
    await deleteFact(userId, factId);
    return apiSuccess({ deleted: true });
  } catch (error) {
    return apiError(error);
  }
}
