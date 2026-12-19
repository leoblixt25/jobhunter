import type { FactCategory } from "@/lib/career/fact-schema";
import type { JobGroundingContext } from "./grounding";
import type {
  DocumentArtifactType,
  DocumentLanguage,
  DocumentTemplateId,
  GeneratedContent,
  GeneratedSectionItem,
  SourceFactSnapshot,
} from "@/lib/validation/document-generation";

type LanguageCopy = {
  title: Record<DocumentArtifactType, string>;
  heading: Record<
    | "summary"
    | "experience"
    | "skills"
    | "education"
    | "certifications"
    | "languages"
    | "opening"
    | "closing"
    | "descriptions",
    string
  >;
  subtitle: (jobTitle: string, employer: string) => string;
  opening: (jobTitle: string, employer: string) => string;
  introduction: string;
  closing: string;
};

const COPY: Record<DocumentLanguage, LanguageCopy> = {
  en: {
    title: {
      summary: "Tailored professional summary",
      cv: "Tailored CV",
      cover_letter: "Cover letter",
      skills: "Verified skills profile",
      improved_descriptions: "Verified experience descriptions",
    },
    heading: {
      summary: "Professional summary",
      experience: "Relevant experience",
      skills: "Skills and tools",
      education: "Education",
      certifications: "Certifications",
      languages: "Languages",
      opening: "Opening",
      closing: "Closing",
      descriptions: "Evidence-based descriptions",
    },
    subtitle: (jobTitle, employer) => `${jobTitle} · ${employer}`,
    opening: (jobTitle, employer) => `Application for ${jobTitle} at ${employer}.`,
    introduction:
      "The statements below are taken from verified career facts and are provided for review.",
    closing:
      "Thank you for considering this application. I am happy to provide any additional verified information requested.",
  },
  es: {
    title: {
      summary: "Resumen profesional adaptado",
      cv: "CV adaptado",
      cover_letter: "Carta de presentación",
      skills: "Perfil de competencias verificado",
      improved_descriptions: "Descripciones de experiencia verificadas",
    },
    heading: {
      summary: "Resumen profesional",
      experience: "Experiencia relevante",
      skills: "Competencias y herramientas",
      education: "Educación",
      certifications: "Certificaciones",
      languages: "Idiomas",
      opening: "Apertura",
      closing: "Cierre",
      descriptions: "Descripciones basadas en evidencia",
    },
    subtitle: (jobTitle, employer) => `${jobTitle} · ${employer}`,
    opening: (jobTitle, employer) => `Solicitud para ${jobTitle} en ${employer}.`,
    introduction:
      "Las declaraciones siguientes proceden de datos profesionales verificados y se presentan para su revisión.",
    closing:
      "Gracias por considerar esta solicitud. Puedo facilitar cualquier información verificada adicional que se solicite.",
  },
};

const ARTIFACT_CATEGORY_PRIORITY: Record<DocumentArtifactType, FactCategory[]> = {
  summary: [
    "professional_summary",
    "job_title",
    "achievement",
    "skill",
    "responsibility",
    "certification",
  ],
  cv: [
    "professional_summary",
    "employment_history",
    "job_title",
    "responsibility",
    "achievement",
    "skill",
    "tool_technology",
    "education",
    "certification",
    "language",
  ],
  cover_letter: [
    "professional_summary",
    "achievement",
    "responsibility",
    "job_title",
    "skill",
    "tool_technology",
    "certification",
  ],
  skills: ["skill", "tool_technology", "language", "certification"],
  improved_descriptions: ["responsibility", "achievement", "job_title"],
};

const EXPERIENCE_CATEGORIES: FactCategory[] = [
  "professional_summary",
  "employment_history",
  "job_title",
  "responsibility",
  "achievement",
];
const SKILL_CATEGORIES: FactCategory[] = [
  "skill",
  "tool_technology",
  "language",
  "certification",
];

function claim(fact: SourceFactSnapshot): GeneratedSectionItem {
  return { kind: "claim", text: fact.description.trim(), factIds: [fact.id] };
}

function template(text: string): GeneratedSectionItem {
  return { kind: "template", text, factIds: [] };
}

function limitFor(templateId: DocumentTemplateId): number {
  return templateId === "concise" ? 5 : 12;
}

function orderFacts(
  facts: SourceFactSnapshot[],
  artifactType: DocumentArtifactType,
): SourceFactSnapshot[] {
  const priority = ARTIFACT_CATEGORY_PRIORITY[artifactType];
  return [...facts].sort(
    (a, b) =>
      (priority.indexOf(a.category) + 1 || priority.length + 1) -
      (priority.indexOf(b.category) + 1 || priority.length + 1),
  );
}

function section(
  heading: string,
  facts: SourceFactSnapshot[],
  limit: number,
): GeneratedContent["sections"][number] | null {
  if (facts.length === 0) return null;
  return { heading, items: facts.slice(0, limit).map(claim) };
}

function nameClaim(facts: SourceFactSnapshot[]): GeneratedSectionItem | null {
  const name = facts.find(
    (fact) => fact.category === "personal_information" && fact.field === "fullName",
  );
  return name ? claim(name) : null;
}

/**
 * Deterministically assembles a document from model-selected, verified facts.
 * Candidate claims are never rewritten; only localized headings and fixed
 * template phrases are generated by code.
 */
export function buildDocumentContent(input: {
  artifactType: DocumentArtifactType;
  language: DocumentLanguage;
  templateId: DocumentTemplateId;
  job: JobGroundingContext;
  facts: SourceFactSnapshot[];
  missingInformation: string[];
}): GeneratedContent {
  const copy = COPY[input.language];
  const limit = limitFor(input.templateId);
  const ordered = orderFacts(input.facts, input.artifactType);
  const sections: GeneratedContent["sections"] = [];
  const byCategory = (categories: FactCategory[]) =>
    ordered.filter((fact) => categories.includes(fact.category));

  if (input.artifactType === "summary") {
    const item = section(copy.heading.summary, ordered, limit);
    if (item) sections.push(item);
  } else if (input.artifactType === "cv") {
    for (const [key, categories] of [
      ["summary", ["professional_summary"]],
      ["experience", EXPERIENCE_CATEGORIES],
      ["skills", SKILL_CATEGORIES],
      ["education", ["education"]],
      ["certifications", ["certification"]],
      ["languages", ["language"]],
    ] as Array<[keyof LanguageCopy["heading"], FactCategory[]]>) {
      const unique = categories.filter(
        (category, index) => categories.indexOf(category) === index,
      );
      const item = section(copy.heading[key], byCategory(unique), limit);
      if (item) sections.push(item);
    }
  } else if (input.artifactType === "cover_letter") {
    const opening = [
      template(copy.opening(input.job.title, input.job.employer)),
      template(copy.introduction),
    ];
    const name = nameClaim(ordered);
    if (name) opening.push(name);
    sections.push({ heading: copy.heading.opening, items: opening });

    const experience = section(
      copy.heading.experience,
      byCategory(EXPERIENCE_CATEGORIES),
      limit,
    );
    if (experience) sections.push(experience);
    const skills = section(copy.heading.skills, byCategory(SKILL_CATEGORIES), limit);
    if (skills) sections.push(skills);

    const closing = [template(copy.closing)];
    if (name) closing.push(name);
    sections.push({ heading: copy.heading.closing, items: closing });
  } else if (input.artifactType === "skills") {
    for (const [key, categories] of [
      ["skills", ["skill", "tool_technology"]],
      ["languages", ["language"]],
      ["certifications", ["certification"]],
    ] as Array<[keyof LanguageCopy["heading"], FactCategory[]]>) {
      const item = section(copy.heading[key], byCategory(categories), limit);
      if (item) sections.push(item);
    }
  } else {
    const descriptions = section(
      copy.heading.descriptions,
      byCategory(["responsibility", "achievement"]),
      limit,
    );
    if (descriptions) sections.push(descriptions);
    const fallback = section(
      copy.heading.summary,
      ordered.filter(
        (fact) => fact.category !== "responsibility" && fact.category !== "achievement",
      ),
      limit,
    );
    if (!descriptions && fallback) sections.push(fallback);
  }

  return {
    title: copy.title[input.artifactType],
    subtitle: copy.subtitle(input.job.title, input.job.employer),
    sections,
    missingInformation: input.missingInformation,
  };
}
