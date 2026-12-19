import type { Metadata } from "next";
import { Sparkles } from "lucide-react";
import { PageHeader } from "@/components/common/page-header";
import { CompletionCard } from "@/components/profile/completion-card";
import { MatchDashboard } from "@/components/matches/match-dashboard";
import {
  ensureProfileRecords,
  getPreferences,
  getProfile,
} from "@/lib/db/repositories/profile";
import { currentUserId } from "@/lib/documents/service";
import { getMatchDashboard } from "@/lib/matching/service";
import { calculateProfileCompletion } from "@/lib/profile-completion";
import { profileSchema } from "@/lib/validation/profile";
import type { DashboardItem } from "@/lib/db/repositories/matches";

type CheckDto = {
  factor: string;
  importance: "mandatory" | "preferred";
  status: "matched" | "partial" | "missing" | "unknown";
  reason: string;
  evidence: string[];
};

export const metadata: Metadata = { title: "Matches" };
export const dynamic = "force-dynamic";

export default async function MatchesPage() {
  const userId = await currentUserId();
  await ensureProfileRecords(userId);
  const [preferences, profile, dashboard] = await Promise.all([
    getPreferences(userId),
    getProfile(userId),
    getMatchDashboard(userId, "recommended", { minScore: 65 }),
  ]);
  const completion = calculateProfileCompletion(
    profileSchema.parse(profile),
    preferences,
  );

  const items = dashboard.items.map((item: DashboardItem) => ({
    job: {
      id: item.job.id,
      title: item.job.title,
      employer: item.job.employer,
      location: item.job.location,
      remoteStatus: item.job.remoteStatus,
      applicationUrl: item.job.applicationUrl,
      postedAt: item.job.postedAt,
    },
    state: item.state,
    match: item.match
      ? {
          id: item.match.id,
          overallScore: item.match.overallScore,
          skillScore: item.match.skillScore,
          experienceScore: item.match.experienceScore,
          locationScore: item.match.locationScore,
          salaryScore: item.match.salaryScore,
          verdict: item.match.verdict,
          strongAreas: item.match.strongAreas as CheckDto[],
          missingQualifications: item.match.missingQualifications as CheckDto[],
          concerns: item.match.concerns as CheckDto[],
          reasons: item.match.reasons as CheckDto[],
        }
      : null,
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Matches"
        description="Explainable 0–100 fit scores from your verified profile, explicit preferences, and job data."
        action={<Sparkles className="text-muted-foreground h-5 w-5" aria-hidden="true" />}
      />
      <CompletionCard score={completion.score} missing={completion.missing} />
      <MatchDashboard
        initialItems={items}
        initialTotal={dashboard.total}
        minScore={preferences.matching.recommendedScore}
      />
    </div>
  );
}
