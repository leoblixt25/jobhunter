import type { LucideIcon } from "lucide-react";
import {
  BriefcaseBusiness,
  CalendarClock,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  Link2,
  Bell,
  Settings,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";

export type NavItem = {
  title: string;
  href: string;
  icon: LucideIcon;
  description: string;
};

export const mainNavItems: NavItem[] = [
  {
    title: "Dashboard",
    href: "/dashboard",
    icon: LayoutDashboard,
    description: "Overview of your job search activity",
  },
  {
    title: "Profile",
    href: "/profile",
    icon: UserRound,
    description: "Professional profile and preferences",
  },
  {
    title: "Documents",
    href: "/documents",
    icon: FileText,
    description: "CVs and generated documents",
  },
  {
    title: "Jobs",
    href: "/jobs",
    icon: BriefcaseBusiness,
    description: "Discover and review job opportunities",
  },
  {
    title: "Matches",
    href: "/matches",
    icon: Sparkles,
    description: "AI match insights (grounded in your data)",
  },
  {
    title: "Applications",
    href: "/applications",
    icon: ClipboardCheck,
    description: "Prepare, approve, and track applications",
  },
  {
    title: "Schedules",
    href: "/schedules",
    icon: CalendarClock,
    description: "Recurring job search schedules",
  },
  {
    title: "Integrations",
    href: "/integrations",
    icon: Link2,
    description: "Authorized job source and submission connectors",
  },
  {
    title: "Notifications",
    href: "/notifications",
    icon: Bell,
    description: "Updates from searches and applications",
  },
  {
    title: "Audit Log",
    href: "/audit",
    icon: ShieldCheck,
    description: "Review key account and application activity",
  },
  {
    title: "Settings",
    href: "/settings",
    icon: Settings,
    description: "Account and workspace settings",
  },
];
