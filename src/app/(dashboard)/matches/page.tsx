import type { Metadata } from "next";
import { Sparkles } from "lucide-react";
import { ModulePlaceholder } from "@/components/common/module-placeholder";

export const metadata: Metadata = { title: "Matches" };

export default function MatchesPage() {
  return (
    <ModulePlaceholder
      title="Matches"
      description="See how jobs align with your profile, with evidence-based explanations."
      icon={Sparkles}
      plannedFeatures={[
        {
          title: "Match scoring",
          description:
            "Score jobs against your selected profile/CV using grounded AI workflows.",
        },
        {
          title: "Strengths and gaps",
          description: "See evidence-backed strengths, gaps, and missing data to review.",
        },
        {
          title: "No fabricated claims",
          description:
            "Match outputs are constrained to user-provided facts and job data.",
        },
        {
          title: "Feedback loop",
          description:
            "Capture relevance feedback to improve ranking preferences over time.",
        },
      ]}
    />
  );
}
