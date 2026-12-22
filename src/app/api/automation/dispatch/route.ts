import { apiError, apiSuccess } from "@/lib/api-response";
import { assertInternalRequest } from "@/lib/internal-auth";
import { dispatchAutomation } from "@/lib/automation/service";
import { dispatchSchema } from "@/lib/validation/automation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertInternalRequest(request);
    const body = dispatchSchema.parse(await request.json().catch(() => ({})));
    const summary = await dispatchAutomation(body);
    return apiSuccess(summary);
  } catch (error) {
    return apiError(error);
  }
}
