import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import { jobSearchFiltersSchema } from "@/lib/jobs/types";
import { runJobSearch } from "@/lib/jobs/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(request: Request) {
  try {
    const userId = await currentUserId();
    const body = (await request.json()) as Record<string, unknown>;
    const filters = jobSearchFiltersSchema.parse(body);
    const sourceIds = Array.isArray(body.sourceIds)
      ? body.sourceIds.filter((item): item is string => typeof item === "string")
      : undefined;
    const result = await runJobSearch(userId, filters, {
      sourceIds,
      checkExpired: body.checkExpired === true,
    });
    return apiSuccess(result);
  } catch (error) {
    return apiError(error);
  }
}
