import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import { listDeletionRequestsForUser, requestDeletion } from "@/lib/privacy/service";
import { deletionRequestSchema } from "@/lib/validation/privacy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const userId = await currentUserId();
    const requests = await listDeletionRequestsForUser(userId);
    return apiSuccess({ requests });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const userId = await currentUserId();
    const body = deletionRequestSchema.parse(await request.json());
    const deletionRequest = await requestDeletion(userId, body);
    return apiSuccess({ request: deletionRequest }, 201);
  } catch (error) {
    return apiError(error);
  }
}
