import { AlertCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { factCategoryLabels, type CareerFactWithSource } from "@/lib/career/fact-schema";
import type { ProfileInput } from "@/lib/validation/profile";

const previewOrder = [
  "personal_information",
  "professional_summary",
  "employment_history",
  "job_title",
  "responsibility",
  "achievement",
  "education",
  "certification",
  "skill",
  "tool_technology",
  "language",
] as const;

function approvedFacts(facts: CareerFactWithSource[]): CareerFactWithSource[] {
  return facts.filter(
    (fact) =>
      fact.verificationStatus === "verified" && fact.confirmationStatus === "confirmed",
  );
}

export function CvPreview({
  facts,
  profile,
  missingInformation,
}: {
  facts: CareerFactWithSource[];
  profile: ProfileInput;
  missingInformation: string[];
}) {
  const approved = approvedFacts(facts);
  const grouped = new Map<string, CareerFactWithSource[]>();
  for (const fact of approved) {
    const group = grouped.get(fact.category) ?? [];
    group.push(fact);
    grouped.set(fact.category, group);
  }

  return (
    <div className="space-y-6 print:text-black">
      <Card className="print:border-none print:shadow-none">
        <CardHeader>
          <CardTitle className="text-xl">
            {profile.headline || "Candidate profile"}
          </CardTitle>
          <p className="text-muted-foreground text-sm">
            {[
              profile.locationText,
              profile.phone,
              profile.linkedinUrl,
              profile.portfolioUrl,
            ]
              .filter((value) => typeof value === "string" && value.trim().length > 0)
              .join(" · ")}
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {profile.summary ? (
            <p className="text-sm leading-relaxed">{profile.summary}</p>
          ) : null}
          {profile.workExperience.length > 0 ? (
            <section className="space-y-3">
              <h2 className="text-base font-semibold">Experience</h2>
              {profile.workExperience.map((item, index) => (
                <div key={item.id ?? index} className="space-y-1">
                  <p className="text-sm font-medium">
                    {item.title} — {item.company}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {[
                      item.startDate,
                      item.endDate || (item.isCurrent ? "Present" : undefined),
                    ]
                      .filter(Boolean)
                      .join(" – ")}
                    {item.location ? ` · ${item.location}` : ""}
                  </p>
                  {item.description ? (
                    <p className="text-sm whitespace-pre-line">{item.description}</p>
                  ) : null}
                  {item.achievements.length > 0 ? (
                    <ul className="text-sm">
                      {item.achievements.map((entry, i) => (
                        <li key={i} className="ml-4 list-disc">
                          {entry}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ))}
            </section>
          ) : null}
          {profile.education.length > 0 ? (
            <section className="space-y-2">
              <h2 className="text-base font-semibold">Education</h2>
              {profile.education.map((item, index) => (
                <p key={item.id ?? index} className="text-sm">
                  {item.degree} — {item.institution}
                  {item.fieldOfStudy ? ` · ${item.fieldOfStudy}` : ""}
                </p>
              ))}
            </section>
          ) : null}
          {profile.certifications.length > 0 ? (
            <section className="space-y-2">
              <h2 className="text-base font-semibold">Certifications</h2>
              {profile.certifications.map((item, index) => (
                <p key={item.id ?? index} className="text-sm">
                  {item.name}
                  {item.issuer ? ` — ${item.issuer}` : ""}
                  {item.date ? ` (${item.date})` : ""}
                </p>
              ))}
            </section>
          ) : null}
          <section className="space-y-2">
            <h2 className="text-base font-semibold">Skills</h2>
            <div className="flex flex-wrap gap-2">
              {profile.skills.length > 0 ? (
                profile.skills.map((item, index) => (
                  <Badge key={index} variant="secondary">
                    {item.name}
                  </Badge>
                ))
              ) : (
                <span className="text-muted-foreground text-sm">
                  No skills added yet.
                </span>
              )}
            </div>
          </section>
          {profile.languages.length > 0 ? (
            <section className="space-y-2">
              <h2 className="text-base font-semibold">Languages</h2>
              <p className="text-sm">
                {profile.languages
                  .map((item) => `${item.name} (${item.proficiency})`)
                  .join(" · ")}
              </p>
            </section>
          ) : null}
        </CardContent>
      </Card>

      <Card className="print:border-none print:shadow-none">
        <CardHeader>
          <CardTitle className="text-base">Approved facts from this CV</CardTitle>
          <p className="text-muted-foreground text-xs">
            Only facts you reviewed and approved are shown. {approved.length} of{" "}
            {facts.length} fact(s) are approved.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {approved.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              Approve extracted facts on the review page to include them here.
            </p>
          ) : (
            previewOrder.map((category) => {
              const items = grouped.get(category) ?? [];
              if (items.length === 0) return null;
              return (
                <section key={category} className="space-y-2">
                  <h3 className="text-sm font-semibold">
                    {factCategoryLabels[category]}
                  </h3>
                  <ul className="space-y-1">
                    {items.map((fact) => (
                      <li key={fact.id} className="text-sm">
                        {fact.description}
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })
          )}
        </CardContent>
      </Card>

      {missingInformation.length > 0 ? (
        <Card className="print:border-none print:shadow-none">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <AlertCircle className="h-4 w-4" aria-hidden="true" />
              Missing information
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground text-sm">
              The CV did not include the following. Nothing was invented to fill the gaps.
            </p>
            <ul className="text-muted-foreground mt-2 space-y-1 text-sm">
              {missingInformation.map((item) => (
                <li key={item} className="ml-4 list-disc">
                  {item}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
