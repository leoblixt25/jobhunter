import { z } from "zod";
import { apiError, apiSuccess } from "@/lib/api-response";
import { createSource, listSources } from "@/lib/db/repositories/jobs";
import { currentUserId } from "@/lib/documents/service";
import { AppError } from "@/lib/errors";
import { jobSourceProviderIds, sourceConfigSchemas } from "@/lib/jobs/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  provider: z.enum(jobSourceProviderIds),
  displayName: z.string().trim().min(1).max(160),
  config: z.record(z.unknown()),
});

export async function GET() {
  try {
    const userId = await currentUserId();
    return apiSuccess({ sources: await listSources(userId) });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const userId = await currentUserId();
    const input = createSchema.parse(await request.json());
    const config = sourceConfigSchemas[input.provider].parse(input.config);
    const source = await createSource({
      userId,
      provider: input.provider,
      displayName: input.displayName,
      config: config as Record<string, unknown>,
    });
    return apiSuccess({ source }, 201);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return apiError(
        new AppError(
          "VALIDATION_ERROR",
          "Invalid job source configuration.",
          error.flatten(),
        ),
      );
    }
    return apiError(error);
  }
}
