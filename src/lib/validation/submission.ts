import { z } from "zod";

export const submissionModes = ["assisted", "authorized_api"] as const;
export type SubmissionMode = (typeof submissionModes)[number];

export const artifactTypes = [
  "cv",
  "cover_letter",
  "supporting_document",
  "answer",
  "package",
] as const;
export type ArtifactType = (typeof artifactTypes)[number];

export const prepareApplicationSchema = z.object({
  jobId: z.string().uuid(),
  baseDocumentId: z.string().uuid().optional(),
  notes: z.string().trim().max(2000).optional(),
});
export type PrepareApplicationInput = z.infer<typeof prepareApplicationSchema>;

export const approvePackageSchema = z.object({
  confirm: z.literal(true),
  notes: z.string().trim().max(1000).optional(),
});
export type ApprovePackageInput = z.infer<typeof approvePackageSchema>;

export const legalAttestationConfirmationSchema = z.object({
  answerId: z.string().uuid(),
  confirm: z.literal(true),
});

export const createSubmissionSchema = z.object({
  mode: z.enum(submissionModes),
  providerKey: z.string().trim().min(1).max(80).optional(),
  confirm: z.literal(true),
  legalAttestationConfirmations: z
    .array(legalAttestationConfirmationSchema)
    .max(50)
    .default([]),
});
export type CreateSubmissionInput = z.infer<typeof createSubmissionSchema>;

export const retrySubmissionSchema = z.object({
  confirm: z.literal(true),
});

export const cancelSubmissionSchema = z.object({
  confirm: z.literal(true),
});

export const completeAssistedSubmissionSchema = z.object({
  confirm: z.literal(true),
  externalReference: z.string().trim().max(200).optional(),
  note: z.string().trim().max(1000).optional(),
});
export type CompleteAssistedSubmissionInput = z.infer<
  typeof completeAssistedSubmissionSchema
>;

export const submissionSettingsSchema = z
  .object({
    approvalMode: z.enum(["manual", "confirmed_auto"]),
    autoSubmitEnabled: z.boolean(),
    autoSubmitRequiresIndividualConfirmation: z.boolean(),
    autoSubmitMaxPerDay: z.number().int().min(0).max(100),
  })
  .refine(
    (value) => !value.autoSubmitEnabled || value.autoSubmitRequiresIndividualConfirmation,
    {
      message: "Individual confirmation cannot be disabled for auto-submission.",
      path: ["autoSubmitRequiresIndividualConfirmation"],
    },
  );
export type SubmissionSettingsInput = z.infer<typeof submissionSettingsSchema>;

export const executeSubmissionSchema = z.object({
  submissionId: z.string().uuid(),
  attemptNo: z.number().int().positive(),
});
