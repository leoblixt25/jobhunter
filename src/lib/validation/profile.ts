import { z } from "zod";

const optionalText = (max: number) =>
  z.string().trim().max(max).optional().or(z.literal(""));

export const employmentSchema = z.object({
  id: z.string().uuid().optional(),
  company: z.string().trim().min(1, "Company is required").max(160),
  title: z.string().trim().min(1, "Title is required").max(160),
  employmentType: z
    .enum(["full_time", "part_time", "contract", "internship", "other"])
    .optional(),
  startDate: z.string().trim().max(20).optional().or(z.literal("")),
  endDate: z.string().trim().max(20).optional().or(z.literal("")),
  isCurrent: z.boolean().default(false),
  location: optionalText(160),
  description: optionalText(4000),
  achievements: z.array(z.string().trim().max(300)).max(20).default([]),
});

export const educationSchema = z.object({
  id: z.string().uuid().optional(),
  institution: z.string().trim().min(1, "Institution is required").max(160),
  degree: z.string().trim().min(1, "Degree is required").max(160),
  fieldOfStudy: optionalText(160),
  startDate: z.string().trim().max(20).optional().or(z.literal("")),
  endDate: z.string().trim().max(20).optional().or(z.literal("")),
  isCurrent: z.boolean().default(false),
  description: optionalText(2000),
});

export const certificationSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, "Certification name is required").max(160),
  issuer: optionalText(160),
  date: optionalText(40),
});

export const skillSchema = z.object({
  name: z.string().trim().min(1, "Skill is required").max(100),
  category: optionalText(80),
  level: z.enum(["beginner", "intermediate", "advanced", "expert"]).optional(),
});

export const languageSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, "Language code is required")
    .max(5, "Use a short ISO language code (e.g. en, sv)"),
  name: z.string().trim().min(1, "Language name is required").max(80),
  proficiency: z.enum(["native", "fluent", "professional", "conversational", "basic"]),
});

export const workAuthorizationSchema = z.object({
  countryCode: z
    .string()
    .trim()
    .length(2, "Use a 2-letter country code")
    .regex(/^[A-Za-z]{2}$/, "Use a 2-letter country code"),
  status: z.enum([
    "citizen",
    "permanent_resident",
    "work_permit",
    "student_visa",
    "requires_sponsorship",
    "other",
  ]),
  permitDetails: optionalText(500),
  needsSponsorship: z.boolean().default(false),
});

export const profileSchema = z.object({
  headline: z.string().trim().max(160).optional().or(z.literal("")),
  summary: z.string().trim().max(6000).optional().or(z.literal("")),
  phone: optionalText(40),
  locationText: optionalText(160),
  countryCode: z
    .string()
    .trim()
    .length(2)
    .regex(/^[A-Za-z]{2}$/)
    .optional()
    .or(z.literal("")),
  linkedinUrl: z.string().trim().url("Enter a valid URL").optional().or(z.literal("")),
  portfolioUrl: z.string().trim().url("Enter a valid URL").optional().or(z.literal("")),
  workExperience: z.array(employmentSchema).max(50).default([]),
  education: z.array(educationSchema).max(30).default([]),
  certifications: z.array(certificationSchema).max(50).default([]),
  skills: z.array(skillSchema).max(150).default([]),
  languages: z.array(languageSchema).max(30).default([]),
  workAuthorization: workAuthorizationSchema.optional(),
});

export const matchWeightsSchema = z.object({
  skills: z.number().min(0).max(100).default(30),
  experience: z.number().min(0).max(100).default(20),
  responsibilities: z.number().min(0).max(100).default(10),
  industry: z.number().min(0).max(100).default(5),
  seniority: z.number().min(0).max(100).default(5),
  location: z.number().min(0).max(100).default(10),
  remote: z.number().min(0).max(100).default(5),
  salary: z.number().min(0).max(100).default(10),
  languages: z.number().min(0).max(100).default(3),
  workAuthorization: z.number().min(0).max(100).default(2),
});

export const matchConfigSchema = z
  .object({
    recommendedScore: z.number().int().min(0).max(100).default(65),
    strongScore: z.number().int().min(0).max(100).default(80),
    weights: matchWeightsSchema.default({
      skills: 30,
      experience: 20,
      responsibilities: 10,
      industry: 5,
      seniority: 5,
      location: 10,
      remote: 5,
      salary: 10,
      languages: 3,
      workAuthorization: 2,
    }),
  })
  .refine((value) => value.strongScore >= value.recommendedScore, {
    message: "Strong-match threshold must be at least the recommended threshold.",
    path: ["strongScore"],
  });

export const jobPreferencesSchema = z.object({
  desiredTitles: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  desiredLocations: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  remoteMode: z.enum(["remote", "hybrid", "onsite", "any"]).default("any"),
  employmentTypes: z
    .array(z.enum(["full_time", "part_time", "contract", "internship", "any"]))
    .max(10)
    .default([]),
  salaryMin: z.number().nonnegative().optional().nullable(),
  salaryMax: z.number().nonnegative().optional().nullable(),
  salaryCurrency: z
    .string()
    .trim()
    .length(3)
    .regex(/^[A-Za-z]{3}$/)
    .optional()
    .nullable(),
  excludedCompanies: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
  excludedKeywords: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
  matching: matchConfigSchema.default({
    recommendedScore: 65,
    strongScore: 80,
    weights: {
      skills: 30,
      experience: 20,
      responsibilities: 10,
      industry: 5,
      seniority: 5,
      location: 10,
      remote: 5,
      salary: 10,
      languages: 3,
      workAuthorization: 2,
    },
  }),
});

export type ProfileInput = z.infer<typeof profileSchema>;
export type EmploymentInput = z.infer<typeof employmentSchema>;
export type EducationInput = z.infer<typeof educationSchema>;
export type CertificationInput = z.infer<typeof certificationSchema>;
export type SkillInput = z.infer<typeof skillSchema>;
export type LanguageInput = z.infer<typeof languageSchema>;
export type WorkAuthorizationInput = z.infer<typeof workAuthorizationSchema>;
export type MatchConfigInput = z.infer<typeof matchConfigSchema>;
export type JobPreferencesInput = z.infer<typeof jobPreferencesSchema>;
