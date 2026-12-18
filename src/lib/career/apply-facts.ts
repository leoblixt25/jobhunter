import type {
  CertificationInput,
  EducationInput,
  EmploymentInput,
  LanguageInput,
  ProfileInput,
  SkillInput,
} from "@/lib/validation/profile";
import type { CareerFact } from "./fact-schema";
import { normalizeForMatching } from "./facts";

const LANGUAGE_CODES: Record<string, string> = {
  english: "en",
  swedish: "sv",
  german: "de",
  french: "fr",
  spanish: "es",
  italian: "it",
  portuguese: "pt",
  norwegian: "no",
  danish: "da",
  finnish: "fi",
  polish: "pl",
  dutch: "nl",
  arabic: "ar",
  chinese: "zh",
  japanese: "ja",
};

const PROFICIENCIES: LanguageInput["proficiency"][] = [
  "native",
  "fluent",
  "professional",
  "conversational",
  "basic",
];

function fromFact<T>(fact: CareerFact, key: string): T | undefined {
  const value = fact.attributes[key];
  return typeof value === "number" || typeof value === "string"
    ? (value as T)
    : undefined;
}

function approved(fact: CareerFact): boolean {
  return (
    fact.verificationStatus === "verified" && fact.confirmationStatus === "confirmed"
  );
}

/**
 * Merges only user-approved facts into the canonical profile.
 * Existing values are never overwritten, and entries are deduplicated by name.
 */
export function applyFactsToProfile(
  profile: ProfileInput,
  facts: CareerFact[],
): ProfileInput {
  const eligible = facts.filter(approved);
  const result: ProfileInput = {
    ...profile,
    workExperience: profile.workExperience.map((item) => ({
      ...item,
      achievements: [...item.achievements],
    })),
    education: profile.education.map((item) => ({ ...item })),
    certifications: profile.certifications.map((item) => ({ ...item })),
    skills: profile.skills.map((item) => ({ ...item })),
    languages: profile.languages.map((item) => ({ ...item })),
  };

  // Name and email stay in the knowledge base: the profile's identity comes
  // from the authenticated account, not from an unverified document claim.
  for (const fact of eligible) {
    const field = fromFact<string>(fact, "field");
    if (fact.category === "personal_information" && field) {
      if (field === "phone" && !result.phone) result.phone = fact.description;
      if (field === "location" && !result.locationText)
        result.locationText = fact.description;
      if (field === "linkedinUrl" && !result.linkedinUrl)
        result.linkedinUrl = fact.description;
      if (field === "portfolioUrl" && !result.portfolioUrl)
        result.portfolioUrl = fact.description;
    }
    if (fact.category === "professional_summary" && !result.summary) {
      result.summary = fact.description;
    }
  }

  const roleMap = new Map<number, EmploymentInput & { responsibilities: string[] }>();
  for (const fact of eligible) {
    const index = fromFact<number>(fact, "roleIndex");
    const field = fromFact<string>(fact, "field");
    if (index === undefined || field === undefined) continue;
    const role = roleMap.get(index) ?? {
      company: "",
      title: "",
      employmentType: undefined,
      startDate: undefined,
      endDate: undefined,
      isCurrent: false,
      location: undefined,
      description: undefined,
      achievements: [],
      responsibilities: [],
    };
    if (field === "company") role.company = fact.description;
    if (field === "title") role.title = fact.description;
    if (field === "startDate") role.startDate = fact.description;
    if (field === "endDate") role.endDate = fact.description;
    if (field === "location") role.location = fact.description;
    if (field === "responsibilities") role.responsibilities.push(fact.description);
    if (field === "achievements") role.achievements.push(fact.description);
    roleMap.set(index, role);
  }
  const existingRoles = new Set(
    result.workExperience.map(
      (item) =>
        `${normalizeForMatching(item.company)}|${normalizeForMatching(item.title)}`,
    ),
  );
  for (const role of roleMap.values()) {
    if (!role.company && !role.title) continue;
    const key = `${normalizeForMatching(role.company)}|${normalizeForMatching(role.title)}`;
    if (existingRoles.has(key)) continue;
    existingRoles.add(key);
    if (!role.description && role.responsibilities.length > 0) {
      role.description = role.responsibilities.map((item) => `- ${item}`).join("\n");
    }
    if (result.workExperience.length < 50) {
      result.workExperience.push({
        company: role.company,
        title: role.title,
        employmentType: role.employmentType,
        startDate: role.startDate,
        endDate: role.endDate,
        isCurrent: role.isCurrent,
        location: role.location,
        description: role.description,
        achievements: role.achievements,
      });
    }
  }

  const educationMap = new Map<number, EducationInput>();
  for (const fact of eligible) {
    const index = fromFact<number>(fact, "educationIndex");
    const field = fromFact<string>(fact, "field");
    if (index === undefined || field === undefined) continue;
    const item = educationMap.get(index) ?? {
      institution: "",
      degree: "",
      fieldOfStudy: undefined,
      startDate: undefined,
      endDate: undefined,
      isCurrent: false,
      description: undefined,
    };
    if (field === "institution") item.institution = fact.description;
    if (field === "degree") item.degree = fact.description;
    if (field === "fieldOfStudy") item.fieldOfStudy = fact.description;
    if (field === "startDate") item.startDate = fact.description;
    if (field === "endDate") item.endDate = fact.description;
    if (field === "description") item.description = fact.description;
    educationMap.set(index, item);
  }
  const existingEducation = new Set(
    result.education.map(
      (item) =>
        `${normalizeForMatching(item.institution)}|${normalizeForMatching(item.degree)}`,
    ),
  );
  for (const item of educationMap.values()) {
    if (!item.institution && !item.degree) continue;
    const key = `${normalizeForMatching(item.institution)}|${normalizeForMatching(item.degree)}`;
    if (existingEducation.has(key)) continue;
    existingEducation.add(key);
    if (result.education.length < 30) result.education.push(item);
  }

  const certificationMap = new Map<number, CertificationInput>();
  for (const fact of eligible) {
    const index = fromFact<number>(fact, "certificationIndex");
    const field = fromFact<string>(fact, "field");
    if (index === undefined || field === undefined) continue;
    const item = certificationMap.get(index) ?? {
      name: "",
      issuer: undefined,
      date: undefined,
    };
    if (field === "name") item.name = fact.description;
    if (field === "issuer") item.issuer = fact.description;
    if (field === "date") item.date = fact.description;
    certificationMap.set(index, item);
  }
  const existingCertifications = new Set(
    result.certifications.map((item) => normalizeForMatching(item.name)),
  );
  for (const item of certificationMap.values()) {
    const key = normalizeForMatching(item.name);
    if (!key || existingCertifications.has(key)) continue;
    existingCertifications.add(key);
    if (result.certifications.length < 50) result.certifications.push(item);
  }

  const existingSkills = new Set(
    result.skills.map((item) => normalizeForMatching(item.name)),
  );
  for (const fact of eligible) {
    if (fact.category !== "skill" && fact.category !== "tool_technology") continue;
    const key = normalizeForMatching(fact.description);
    if (!key || existingSkills.has(key)) continue;
    existingSkills.add(key);
    if (result.skills.length < 150) {
      const skill: SkillInput = { name: fact.description };
      result.skills.push(skill);
    }
  }

  const languageMap = new Map<number, Partial<LanguageInput>>();
  for (const fact of eligible) {
    const index = fromFact<number>(fact, "languageIndex");
    const field = fromFact<string>(fact, "field");
    if (index === undefined || field === undefined) continue;
    const item = languageMap.get(index) ?? {};
    if (field === "name") item.name = fact.description;
    if (field === "proficiency") {
      const proficiency = PROFICIENCIES.find(
        (value) => value === normalizeForMatching(fact.description),
      );
      if (proficiency) item.proficiency = proficiency;
    }
    languageMap.set(index, item);
  }
  const existingLanguages = new Set(
    result.languages.map((item) => normalizeForMatching(item.name)),
  );
  for (const item of languageMap.values()) {
    if (!item.name || !item.proficiency) continue;
    const code = LANGUAGE_CODES[normalizeForMatching(item.name)];
    if (!code) continue;
    if (existingLanguages.has(normalizeForMatching(item.name))) continue;
    existingLanguages.add(normalizeForMatching(item.name));
    if (result.languages.length < 30) {
      result.languages.push({ code, name: item.name, proficiency: item.proficiency });
    }
  }

  return result;
}
