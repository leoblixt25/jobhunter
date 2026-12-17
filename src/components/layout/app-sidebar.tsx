import Link from "next/link";
import { BriefcaseBusiness } from "lucide-react";
import { SidebarNav } from "./sidebar-nav";
import { Badge } from "@/components/ui/badge";

export function AppSidebar() {
  return (
    <aside className="border-border bg-card/50 hidden w-64 shrink-0 border-r lg:flex lg:flex-col">
      <div className="border-border flex h-16 items-center gap-3 border-b px-6">
        <Link href="/dashboard" className="flex items-center gap-2">
          <div className="bg-primary text-primary-foreground flex h-8 w-8 items-center justify-center rounded-lg">
            <BriefcaseBusiness className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="flex flex-col">
            <span className="text-sm leading-none font-semibold tracking-tight">
              JobHunter
            </span>
            <span className="text-muted-foreground text-[11px]">
              AI job search workspace
            </span>
          </div>
        </Link>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4">
        <SidebarNav />
      </div>

      <div className="border-border border-t px-4 py-4">
        <div className="bg-muted/60 rounded-lg p-3">
          <div className="mb-1 flex items-center gap-2">
            <Badge variant="secondary" className="text-[10px]">
              Phase 2
            </Badge>
          </div>
          <p className="text-muted-foreground text-xs">
            Auth and profile are active. Job sources and AI drafting remain planned.
          </p>
        </div>
      </div>
    </aside>
  );
}
