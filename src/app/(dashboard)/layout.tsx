import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { requireVerifiedSessionUser } from "@/lib/auth/session";
import { getUserByFirebaseUid } from "@/lib/db/repositories/profile";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let session;
  try {
    session = await requireVerifiedSessionUser();
  } catch {
    redirect("/login");
  }

  const user = await getUserByFirebaseUid(session.uid);
  const displayName = user?.displayName ?? session.name ?? session.email ?? "User";
  const email = user?.email ?? session.email ?? "";
  const initials = displayName
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <AppShell user={{ name: displayName, email, initials: initials || "U" }}>
      {children}
    </AppShell>
  );
}
