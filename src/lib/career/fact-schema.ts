import { z } from "zod";

export const factCategories = [
  "personal_information",
  "professional_summary",
  "employment_history",
  "job_title",
  "responsibility",
  "achievement",
  "skill",
  "education",
  "certification",
  "language",
  "tool_technology",
] as const;

export type FactCategory = (typeof factCategories)[number];

export const factCategoryLabels: Record<FactCategory, string> = {
  personal_information: "Personal information",
  professional_summary: "Professional summary",
  employment_history: "Employment history",
  job_title: "Job title",
  responsibility: "Responsibility",
  achievement: "Achievement",
  skill: "Skill",
  education: "Education",
  certification: "Certification",
  language: "Language",
  tool_technology: "Tools & technologies",
};

export const verificationStatuses = ["unverified", "verified", "rejected"] as const;
export type VerificationStatus = (typeof verificationStatuses)[number];

export const confirmationStatuses = ["pending", "confirmed", "rejected"] as const;
export type ConfirmationStatus = (typeof confirmationStatuses)[number];

export type CareerFact = {
  id: string;
  userId: string;
  documentId: string;
  extractionId: string;
  dedupeKey: string;
  category: FactCategory;
  description: string;
  attributes: Record<string, unknown>;
  extractionConfidence: number;
  verificationStatus: VerificationStatus;
  confirmationStatus: ConfirmationStatus;
  confirmedAt: Date | null;
  createdBy: "ai" | "user";
  createdAt: Date;
  updatedAt: Date;
};

export type CareerFactWithSource = CareerFact & {
  sourceDocumentName: string;
};

export const factEditSchema = z
  .object({
    description: z
      .string()
      .trim()
      .min(1, "Fact description is required")
      .max(2000)
      .optional(),
    category: z.enum(factCategories).optional(),
    decision: z.enum(["confirm", "reject"]).optional(),
  })
  .refine(
    (value) =>
      value.description !== undefined ||
      value.category !== undefined ||
      value.decision !== undefined,
    { message: "Provide a description, category, or decision." },
  );

export type FactEditInput = z.infer<typeof factEditSchema>;
