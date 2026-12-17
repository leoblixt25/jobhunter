import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const cookieStore = { get: vi.fn() };
vi.mock("next/headers", () => ({ cookies: async () => cookieStore }));

const verifyIdToken = vi.fn();
const createSessionCookie = vi.fn();
const verifySessionCookie = vi.fn();
vi.mock("@/lib/firebase/server", () => ({
  getFirebaseAdmin: () => ({
    auth: { verifyIdToken, createSessionCookie, verifySessionCookie },
  }),
}));

import { requireSessionUser, requireVerifiedSessionUser } from "@/lib/auth/session";

describe("session access control", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cookieStore.get.mockReset();
  });

  it("rejects requests without a session cookie", async () => {
    cookieStore.get.mockReturnValue(undefined);
    await expect(requireSessionUser()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("rejects invalid or expired session cookies", async () => {
    cookieStore.get.mockReturnValue({ value: "invalid" });
    verifySessionCookie.mockRejectedValue(new Error("expired"));
    await expect(requireSessionUser()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("allows a valid session", async () => {
    cookieStore.get.mockReturnValue({ value: "valid" });
    verifySessionCookie.mockResolvedValue({
      uid: "uid-1",
      email: "user@example.com",
      email_verified: true,
    });

    const user = await requireSessionUser();
    expect(user).toMatchObject({ uid: "uid-1", emailVerified: true });
  });

  it("blocks unverified users from protected data", async () => {
    cookieStore.get.mockReturnValue({ value: "valid" });
    verifySessionCookie.mockResolvedValue({
      uid: "uid-2",
      email: "user@example.com",
      email_verified: false,
    });

    await expect(requireVerifiedSessionUser()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
