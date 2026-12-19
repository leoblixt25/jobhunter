import { z } from "zod";
import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import { markJobState } from "@/lib/matching/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ jobId: string }> };

const stateSchema = z.object({
  state: z.enum(["new", "saved", "rejected"]),
  notes: z.string().trim().max(2000).optional(),
});

export async function POST(request: Request, context: Context) {
  try {
    const userId = await currentUserId();
    const { jobId } = await context.params;
    const input = stateSchema.parse(await request.json());
    const state = await markJobState(userId, jobId, input.state, input.notes);
    return apiSuccess({ jobId, state });
  } catch (error) {
    return apiError(error);
  }
}
