import { apiError, apiSuccess } from "@/lib/api-response";
import { listDocuments } from "@/lib/db/repositories/documents";
import { AppError } from "@/lib/errors";
import { currentUserId, uploadCvDocument } from "@/lib/documents/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const userId = await currentUserId();
    return apiSuccess({ documents: await listDocuments(userId) });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const userId = await currentUserId();
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Select a PDF, DOCX, or TXT file to upload.",
      );
    }
    const document = await uploadCvDocument(userId, file);
    return apiSuccess({ document }, 201);
  } catch (error) {
    return apiError(error);
  }
}
