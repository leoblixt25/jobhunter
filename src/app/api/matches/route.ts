import { z } from "zod";
import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import { getMatchDashboard, scoreAllJobs, scoreStoredJob } from "@/lib/matching/service";
import { matchViews } from "@/lib/matching/views";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const dashboardSchema = z.object({
  view: z.enum(matchViews).default("recommended"),
  minScore: z.coerce.number().int().min(0).max(100).default(65),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

export async function GET(request: Request) {
  try {
    const userId = await currentUserId();
    const params = new URL(request.url).searchParams;
    const input = dashboardSchema.parse({
      view: params.get("view") ?? undefined,
      minScore: params.get("minScore") ?? undefined,
      limit: params.get("limit") ?? undefined,
      offset: params.get("offset") ?? undefined,
    });
    return apiSuccess(
      await getMatchDashboard(userId, input.view, {
        minScore: input.minScore,
        limit: input.limit,
        offset: input.offset,
      }),
    );
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const userId = await currentUserId();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (typeof body.jobId === "string" && body.jobId) {
      return apiSuccess(await scoreStoredJob(userId, body.jobId));
    }
    return apiSuccess(await scoreAllJobs(userId));
  } catch (error) {
    return apiError(error);
  }
}
