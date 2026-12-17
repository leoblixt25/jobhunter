import type { Metadata } from "next";
import Link from "next/link";
import {
  BriefcaseBusiness,
  CalendarClock,
  CheckCircle2,
  FileText,
  Sparkles,
  ArrowRight,
} from "lucide-react";
import { PageHeader } from "@/components/common/page-header";
import { CompletionCard } from "@/components/profile/completion-card";
import { requireVerifiedSessionUser } from "@/lib/auth/session";
import {
  ensureProfileRecords,
  getPreferences,
  getProfile,
  getUserByFirebaseUid,
  upsertUser,
} from "@/lib/db/repositories/profile";
import { calculateProfileCompletion } from "@/lib/profile-completion";
import { profileSchema } from "@/lib/validation/profile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Dashboard",
};

const mockStats = [
  {
    label: "Saved jobs",
    value: "12",
    note: "Example data",
    icon: BriefcaseBusiness,
  },
  {
    label: "Strong matches",
    value: "3",
    note: "Example data",
    icon: Sparkles,
  },
  {
    label: "Applications in progress",
    value: "2",
    note: "Example data",
    icon: FileText,
  },
  {
    label: "Scheduled searches",
    value: "1",
    note: "Example data",
    icon: CalendarClock,
  },
] as const;

const mockActivity = [
  {
    title: "Profile created (example)",
    description: "A completed profile will be used to ground AI matching and drafting.",
    status: "Planned",
  },
  {
    title: "CV uploaded (example)",
    description: "Uploaded CVs will be stored securely and parsed for review.",
    status: "Planned",
  },
  {
    title: "Daily search schedule (example)",
    description: "Recurring searches will run via Cloud Scheduler and Cloud Tasks.",
    status: "Planned",
  },
] as const;

const nextSteps = [
  {
    title: "Complete your profile",
    description: "Add experience, skills, and preferences for better matching.",
    href: "/profile",
  },
  {
    title: "Upload a CV",
    description: "Store a base CV to tailor for each job.",
    href: "/documents",
  },
  {
    title: "Configure a job search",
    description: "Define filters and schedule recurring searches.",
    href: "/jobs",
  },
] as const;

export default async function DashboardPage() {
  const session = await requireVerifiedSessionUser();
  let user = await getUserByFirebaseUid(session.uid);
  if (!user) {
    user = await upsertUser({
      firebaseUid: session.uid,
      email: session.email ?? "",
      displayName: session.name,
      photoUrl: session.picture,
    });
  }
  await ensureProfileRecords(user.id);
  const profile = await getProfile(user.id);
  const preferences = await getPreferences(user.id);
  const completion = calculateProfileCompletion(
    profileSchema.parse({
      headline: profile.headline,
      summary: profile.summary,
      phone: profile.phone,
      locationText: profile.locationText,
      countryCode: profile.countryCode,
      linkedinUrl: profile.linkedinUrl,
      portfolioUrl: profile.portfolioUrl,
      workExperience: profile.workExperience,
      education: profile.education,
      skills: profile.skills,
      languages: profile.languages,
      workAuthorization: profile.workAuthorization,
    }),
    preferences,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Overview of your job search, matches, and application activity."
        action={
          <Badge variant="warning" className="font-medium">
            Activity metrics below are demo data
          </Badge>
        }
      />

      <CompletionCard score={completion.score} missing={completion.missing} />

      <section
        aria-label="Key metrics"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {mockStats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Card key={stat.label}>
              <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
                <CardDescription>{stat.label}</CardDescription>
                <Icon className="text-muted-foreground h-4 w-4" aria-hidden="true" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-semibold">{stat.value}</div>
                <p className="text-muted-foreground mt-1 text-xs">{stat.note}</p>
              </CardContent>
            </Card>
          );
        })}
      </section>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Recent activity</CardTitle>
            <CardDescription>
              Example activity items to illustrate the future workflow. No real user data
              is connected yet.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-4">
              {mockActivity.map((item) => (
                <li
                  key={item.title}
                  className="border-border flex items-start gap-3 rounded-lg border p-4"
                >
                  <div className="bg-muted text-muted-foreground mt-0.5 rounded-full p-1.5">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-foreground text-sm font-medium">{item.title}</p>
                      <Badge variant="outline">{item.status}</Badge>
                    </div>
                    <p className="text-muted-foreground mt-1 text-sm">
                      {item.description}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Getting started</CardTitle>
            <CardDescription>
              Phase 1 foundation is in place. These areas will be connected in upcoming
              phases.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {nextSteps.map((step) => (
              <Link
                key={step.href}
                href={step.href}
                className="border-border hover:bg-accent flex items-start justify-between gap-3 rounded-lg border p-3 transition-colors"
              >
                <div>
                  <p className="text-foreground text-sm font-medium">{step.title}</p>
                  <p className="text-muted-foreground mt-1 text-xs">{step.description}</p>
                </div>
                <ArrowRight
                  className="text-muted-foreground mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
              </Link>
            ))}
            <div className="pt-2">
              <Button asChild className="w-full">
                <Link href="/profile">Go to profile</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
