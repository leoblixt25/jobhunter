import type { ReactNode } from "react";
import { AppSidebar } from "./app-sidebar";
import { AppHeader, type HeaderUser } from "./app-header";

type AppShellProps = {
  children: ReactNode;
  user: HeaderUser;
};

export function AppShell({ children, user }: AppShellProps) {
  return (
    <div className="bg-background flex min-h-screen">
      <AppSidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader user={user} />
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
