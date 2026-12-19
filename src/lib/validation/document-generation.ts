import { z } from "zod";
import { factCategories } from "@/lib/career/fact-schema";

export const documentArtifactTypes = [
  "summary",
  "cv",
  "cover_letter",
  "skills",
  "improved_descriptions",
] as const;
export type DocumentArtifactType = (typeof documentArtifactTypes)[number];

export const documentLanguages = ["en", "es"] as const;
export type DocumentLanguage = (typeof documentLanguages)[number];

export const documentTemplates = ["standard", "concise"] as const;
export type DocumentTemplateId = (typeof documentTemplates)[number];

export const documentArtifactLabels: Record<DocumentArtifactType, string> = {
  summary: "Tailored professional summary",
  cv: "Tailored CV",
  cover_letter: "Cover letter",
  skills: "Skills profile",
  improved_descriptions: "Improved experience descriptions",
};

export const documentLanguageLabels: Record<DocumentLanguage, string> = {
  en: "English",
  es: "Español",
};

export const documentTemplateLabels: Record<DocumentTemplateId, string> = {
  standard: "Standard",
  concise: "Concise",
};

export const generateDocumentRequestSchema = z.object({
  jobId: z.string().uuid(),
  artifactType: z.enum(documentArtifactTypes),
  language: z.enum(documentLanguages),
  templateId: z.enum(documentTemplates),
  force: z.boolean().default(false),
});

export type GenerateDocumentRequest = z.infer<typeof generateDocumentRequestSchema>;

export const documentFactSelectionSchema = z.object({
  selectedFactIds: z.array(z.string().uuid()).max(50),
  missingInformation: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  rationale: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
});

export type DocumentFactSelection = z.infer<typeof documentFactSelectionSchema>;

export const sourceFactSnapshotSchema = z.object({
  id: z.string().uuid(),
  category: z.enum(factCategories),
  description: z.string().min(1),
  evidence: z.string().nullable(),
  sourceDocumentName: z.string(),
  field: z.string().nullable(),
});

export type SourceFactSnapshot = z.infer<typeof sourceFactSnapshotSchema>;

export const generatedSectionItemSchema = z
  .object({
    kind: z.enum(["claim", "template"]).default("claim"),
    text: z.string().trim().min(1).max(2000),
    factIds: z.array(z.string().uuid()).max(20).default([]),
  })
  .refine((item) => item.kind === "template" || item.factIds.length > 0, {
    message: "A verified fact reference is required for every candidate claim.",
    path: ["factIds"],
  });

export const generatedContentSchema = z.object({
  title: z.string().trim().min(1).max(200),
  subtitle: z.string().trim().max(200).nullable().default(null),
  sections: z
    .array(
      z.object({
        heading: z.string().trim().min(1).max(200),
        items: z.array(generatedSectionItemSchema).max(100),
      }),
    )
    .max(20),
  missingInformation: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
});

export type GeneratedContent = z.infer<typeof generatedContentSchema>;
export type GeneratedSection = GeneratedContent["sections"][number];
export type GeneratedSectionItem = GeneratedSection["items"][number];

export const updateGeneratedDocumentSchema = z.object({
  content: generatedContentSchema,
});
