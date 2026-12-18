import { z } from "zod";

/**
 * Structured output contract for CV extraction.
 * Every fact must carry an exact evidence quote so it can be verified against
 * the source document before it is stored in the career knowledge base.
 */
export const extractedValueSchema = z.object({
  value: z
    .string()
    .trim()
    .min(1)
    .describe("A fact copied from the CV. Do not reword, complete, or invent values."),
  evidence: z
    .string()
    .trim()
    .min(1)
    .describe("An exact, verbatim substring of the CV text that contains this value."),
  confidence: z
    .number()
    .min(0)
    .max(1)
    .describe("Extraction confidence from 0 (uncertain) to 1 (certain)."),
});

const optionalValue = extractedValueSchema.nullable().optional();

export const cvExtractionSchema = z.object({
  personalInformation: z
    .object({
      fullName: optionalValue,
      email: optionalValue,
      phone: optionalValue,
      location: optionalValue,
      linkedinUrl: optionalValue,
      portfolioUrl: optionalValue,
    })
    .default({}),
  professionalSummary: optionalValue,
  employment: z
    .array(
      z.object({
        company: optionalValue,
        title: optionalValue,
        startDate: optionalValue,
        endDate: optionalValue,
        location: optionalValue,
        responsibilities: z.array(extractedValueSchema).default([]),
        achievements: z.array(extractedValueSchema).default([]),
      }),
    )
    .default([]),
  skills: z.array(extractedValueSchema).default([]),
  education: z
    .array(
      z.object({
        institution: optionalValue,
        degree: optionalValue,
        fieldOfStudy: optionalValue,
        startDate: optionalValue,
        endDate: optionalValue,
        description: optionalValue,
      }),
    )
    .default([]),
  certifications: z
    .array(
      z.object({
        name: optionalValue,
        issuer: optionalValue,
        date: optionalValue,
      }),
    )
    .default([]),
  languages: z
    .array(
      z.object({
        name: optionalValue,
        proficiency: optionalValue,
      }),
    )
    .default([]),
  toolsAndTechnologies: z.array(extractedValueSchema).default([]),
  missingInformation: z.array(z.string().trim().min(1)).default([]),
});

export type CvExtraction = z.infer<typeof cvExtractionSchema>;
export type ExtractedValue = z.infer<typeof extractedValueSchema>;

export const CV_EXTRACTION_PROMPT_VERSION = "cv-extraction-v1";
