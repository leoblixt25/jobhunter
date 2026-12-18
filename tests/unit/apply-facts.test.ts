import { describe, expect, it } from "vitest";
import { applyFactsToProfile } from "@/lib/career/apply-facts";
import type { CareerFact } from "@/lib/career/fact-schema";
import { profileSchema } from "@/lib/validation/profile";

function fact(
  overrides: Partial<CareerFact> & Pick<CareerFact, "category" | "description">,
): CareerFact {
  return {
    id: crypto.randomUUID(),
    userId: "user-1",
    documentId: "document-1",
    extractionId: "extraction-1",
    dedupeKey: overrides.description,
    attributes: {},
    extractionConfidence: 0.95,
    verificationStatus: "verified",
    confirmationStatus: "confirmed",
    confirmedAt: new Date(),
    createdBy: "ai",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("apply approved career facts", () => {
  it("ignores facts that were not approved", () => {
    const profile = profileSchema.parse({ headline: "Existing headline" });
    const result = applyFactsToProfile(profile, [
      fact({
        category: "professional_summary",
        description: "Unverified summary",
        verificationStatus: "unverified",
        confirmationStatus: "pending",
      }),
      fact({
        category: "skill",
        description: "Rejected skill",
        confirmationStatus: "rejected",
      }),
    ]);
    expect(result.summary).toBeUndefined();
    expect(result.skills).toHaveLength(0);
    expect(result.headline).toBe("Existing headline");
  });

  it("maps approved contact facts without changing the account-derived headline or email", () => {
    const result = applyFactsToProfile(profileSchema.parse({}), [
      fact({
        category: "personal_information",
        description: "Alex Candidate",
        attributes: { field: "fullName" },
      }),
      fact({
        category: "personal_information",
        description: "+46 70 123 45 67",
        attributes: { field: "phone" },
      }),
      fact({
        category: "personal_information",
        description: "Stockholm, Sweden",
        attributes: { field: "location" },
      }),
    ]);
    expect(result.headline).toBeUndefined();
    expect(result.phone).toBe("+46 70 123 45 67");
    expect(result.locationText).toBe("Stockholm, Sweden");
  });

  it("builds one employment entry from role facts and deduplicates skills", () => {
    const result = applyFactsToProfile(profileSchema.parse({}), [
      fact({
        category: "employment_history",
        description: "Northstar Systems",
        attributes: { roleIndex: 0, field: "company" },
      }),
      fact({
        category: "job_title",
        description: "Senior Backend Engineer",
        attributes: { roleIndex: 0, field: "title" },
      }),
      fact({
        category: "achievement",
        description: "Improved API response times by 35 percent",
        attributes: { roleIndex: 0, field: "achievements" },
      }),
      fact({ category: "skill", description: "TypeScript" }),
      fact({ category: "tool_technology", description: "typescript" }),
      fact({ category: "skill", description: "PostgreSQL" }),
    ]);

    expect(result.workExperience).toHaveLength(1);
    expect(result.workExperience[0]).toMatchObject({
      company: "Northstar Systems",
      title: "Senior Backend Engineer",
    });
    expect(result.workExperience[0].achievements).toContain(
      "Improved API response times by 35 percent",
    );
    expect(result.skills.map((item) => item.name)).toEqual(["TypeScript", "PostgreSQL"]);
  });

  it("adds certifications and languages only when they are complete", () => {
    const result = applyFactsToProfile(profileSchema.parse({}), [
      fact({
        category: "certification",
        description: "AWS Certified Developer",
        attributes: { certificationIndex: 0, field: "name" },
      }),
      fact({
        category: "certification",
        description: "Amazon Web Services",
        attributes: { certificationIndex: 0, field: "issuer" },
      }),
      fact({
        category: "language",
        description: "English",
        attributes: { languageIndex: 0, field: "name" },
      }),
      fact({
        category: "language",
        description: "Fluent",
        attributes: { languageIndex: 0, field: "proficiency" },
      }),
    ]);

    expect(result.certifications).toEqual([
      { name: "AWS Certified Developer", issuer: "Amazon Web Services" },
    ]);
    expect(result.languages).toEqual([
      { code: "en", name: "English", proficiency: "fluent" },
    ]);
  });

  it("never overwrites existing profile values", () => {
    const profile = profileSchema.parse({
      summary: "My own summary",
      skills: [{ name: "Leadership" }],
    });
    const result = applyFactsToProfile(profile, [
      fact({ category: "professional_summary", description: "AI summary" }),
      fact({ category: "skill", description: "Leadership" }),
    ]);
    expect(result.summary).toBe("My own summary");
    expect(result.skills.map((item) => item.name)).toEqual(["Leadership"]);
  });
});
