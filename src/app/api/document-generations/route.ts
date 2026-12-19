import { z } from "zod";
import { apiError, apiSuccess } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import { generateDocument, listGenerations } from "@/lib/documents/generation/service";
import {
  documentArtifactTypes,
  generateDocumentRequestSchema,
} from "@/lib/validation/document-generation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const listQuerySchema = z.object({
  jobId: z.string().uuid().optional(),
  artifactType: z.enum(documentArtifactTypes).optional(),
  limit: z.coerce.number().int().positive().max(100).default(50),
  offset: z.coerce.number().int().nonnegative().default(0),
});

export async function GET(request: Request) {
  try {
    const userId = await currentUserId();
    const url = new URL(request.url);
    const filters = listQuerySchema.parse({
      jobId: url.searchParams.get("jobId") ?? undefined,
      artifactType: url.searchParams.get("artifactType") ?? undefined,
      limit: url.searchParams.get("limit") ?? undefined,
      offset: url.searchParams.get("offset") ?? undefined,
    });
    return apiSuccess(await listGenerations(userId, filters));
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const userId = await currentUserId();
    const body = generateDocumentRequestSchema.parse(await request.json());
    return apiSuccess(await generateDocument(userId, body), 201);
  } catch (error) {
    return apiError(error);
  }
}
