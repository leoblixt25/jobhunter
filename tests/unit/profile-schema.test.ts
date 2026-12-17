import { describe, expect, it } from "vitest";
import { calculateProfileCompletion } from "@/lib/profile-completion";
import {
  jobPreferencesSchema,
  profileSchema,
  type ProfileInput,
} from "@/lib/validation/profile";

const emptyProfile: ProfileInput = profileSchema.parse({});

describe("profile validation", () => {
  it("accepts an empty profile with defaults", () => {
    expect(profileSchema.safeParse({}).success).toBe(true);
  });

  it("rejects invalid URLs", () => {
    const result = profileSchema.safeParse({ linkedinUrl: "not-a-url" });
    expect(result.success).toBe(false);
  });

  it("rejects invalid language proficiency", () => {
    const result = profileSchema.safeParse({
      languages: [{ code: "en", name: "English", proficiency: "wizard" }],
    });
    expect(result.success).toBe(false);
  });

  it("rejects invalid work authorisation country code", () => {
    const result = profileSchema.safeParse({
      workAuthorization: { countryCode: "SWE", status: "citizen" },
    });
    expect(result.success).toBe(false);
  });

  it("accepts multiple employment and education records", () => {
    const result = profileSchema.safeParse({
      workExperience: [
        { company: "A", title: "Engineer" },
        { company: "B", title: "Senior Engineer" },
      ],
      education: [
        { institution: "University A", degree: "BSc" },
        { institution: "University B", degree: "MSc" },
      ],
      skills: [{ name: "TypeScript" }, { name: "PostgreSQL" }],
      languages: [{ code: "sv", name: "Swedish", proficiency: "native" }],
    });
    expect(result.success).toBe(true);
  });

  it("validates job preferences", () => {
    expect(
      jobPreferencesSchema.safeParse({
        desiredTitles: ["Engineer"],
        remoteMode: "hybrid",
      }).success,
    ).toBe(true);
    expect(jobPreferencesSchema.safeParse({ remoteMode: "sometimes" }).success).toBe(
      false,
    );
  });
});

describe("profile completion", () => {
  it("starts low and increases when data is added", () => {
    const initial = calculateProfileCompletion(emptyProfile);
    const complete = calculateProfileCompletion({
      ...emptyProfile,
      headline: "Engineer",
      summary: "Summary",
      locationText: "Stockholm",
      workExperience: [
        { company: "A", title: "Engineer", isCurrent: false, achievements: [] },
      ],
      education: [{ institution: "U", degree: "BSc", isCurrent: false }],
      skills: [{ name: "TypeScript" }, { name: "React" }, { name: "PostgreSQL" }],
      languages: [{ code: "en", name: "English", proficiency: "native" }],
      workAuthorization: {
        countryCode: "SE",
        status: "citizen",
        needsSponsorship: false,
      },
    });

    expect(initial.score).toBe(0);
    expect(complete.score).toBeGreaterThan(initial.score);
    expect(complete.missing).toContain("Job preferences");
  });
});
