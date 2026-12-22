import { NextResponse } from "next/server";
import { apiError } from "@/lib/api-response";
import { currentUserId } from "@/lib/documents/service";
import { exportUserData } from "@/lib/privacy/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const userId = await currentUserId();
    const data = await exportUserData(userId);
    return NextResponse.json(
      { data },
      {
        headers: {
          "Content-Disposition": 'attachment; filename="jobhunter-data-export.json"',
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    return apiError(error);
  }
}
