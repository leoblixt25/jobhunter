import { apiError, apiSuccess } from "@/lib/api-response";
import { listJobs } from "@/lib/db/repositories/jobs";
import { currentUserId } from "@/lib/documents/service";
import { jobSearchFiltersSchema } from "@/lib/jobs/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const userId = await currentUserId();
    const params = new URL(request.url).searchParams;
    const filters = jobSearchFiltersSchema.parse({
      keywords: params.get("keywords") ?? undefined,
      title: params.get("title") ?? undefined,
      location: params.get("location") ?? undefined,
      remoteStatus: params.get("remoteStatus") ?? undefined,
      employmentType: params.get("employmentType") ?? undefined,
      minSalary: params.has("minSalary") ? Number(params.get("minSalary")) : undefined,
      postedAfter: params.get("postedAfter") ?? undefined,
      status: params.get("status") ?? undefined,
      limit: params.get("limit") ?? undefined,
      offset: params.get("offset") ?? undefined,
    });
    return apiSuccess(await listJobs(userId, filters));
  } catch (error) {
    return apiError(error);
  }
}
