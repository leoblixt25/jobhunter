import "server-only";

import { timingSafeEqual } from "node:crypto";
import { getServerEnv } from "@/env";
import { AppError } from "@/lib/errors";

/** Authenticates server-to-server scheduler/task calls. Never exposed to browsers. */
export function assertInternalRequest(request: Request): void {
  const expected = getServerEnv().INTERNAL_TASK_TOKEN;
  if (!expected) {
    throw new AppError("PRECONDITION_FAILED", "Internal task token is not configured.");
  }
  const supplied =
    request.headers.get("x-internal-task-token") ??
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    "";
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);
  const valid =
    expectedBuffer.length === suppliedBuffer.length &&
    timingSafeEqual(expectedBuffer, suppliedBuffer);
  if (!valid) throw new AppError("UNAUTHORIZED", "Invalid internal task token.");
}
