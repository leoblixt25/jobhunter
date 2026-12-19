import { z } from "zod";
import { sourceFactSnapshotSchema } from "@/lib/validation/document-generation";

export const questionCategories = [
  "experience",
  "skills",
  "education",
  "motivation",
  "availability",
  "location",
  "salary",
  "work_authorization",
  "legal",
  "other",
] as const;
export type QuestionCategory = (typeof questionCategories)[number];

export const questionCategoryLabels: Record<QuestionCategory, string> = {
  experience: "Experience",
  skills: "Skills",
  education: "Education",
  motivation: "Motivation",
  availability: "Availability",
  location: "Location",
  salary: "Compensation",
  work_authorization: "Work authorisation",
  legal: "Sensitive or legally significant",
  other: "Other",
};

export const qaSourceFactSchema = sourceFactSnapshotSchema;
export type QaSourceFact = z.infer<typeof qaSourceFactSchema>;

export const applicationQuestionSchema = z.object({
  text: z.string().trim().min(3).max(1000),
});

export const generateAnswerRequestSchema = z.object({
  question: applicationQuestionSchema,
  force: z.boolean().default(false),
});

export type GenerateAnswerRequest = z.infer<typeof generateAnswerRequestSchema>;

/** Structured output contract for the Q&A selection flow. The model never writes candidate claims. */
export const applicationAnswerSelectionSchema = z.object({
  classification: z.enum(questionCategories),
  selectedFactIds: z.array(z.string().uuid()).max(20),
  missingFacts: z.array(z.string().trim().min(1).max(200)).max(10).default([]),
  confidence: z.number().min(0).max(1),
  needsUserInput: z.boolean(),
  legalSignificance: z.boolean(),
  rationale: z.array(z.string().trim().min(1).max(300)).max(5).default([]),
});

export type ApplicationAnswerSelection = z.infer<typeof applicationAnswerSelectionSchema>;

export const answerContentSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  evidenceFactIds: z.array(z.string().uuid()).max(20),
  missingFacts: z.array(z.string().trim().min(1).max(200)).max(10),
  rationale: z.array(z.string().trim().min(1).max(300)).max(5),
});

export type AnswerContent = z.infer<typeof answerContentSchema>;

export const updateAnswerSchema = z.object({
  text: z.string().trim().min(1).max(2000),
});

export const approveAnswerSchema = z.object({
  confirm: z.literal(true),
});
