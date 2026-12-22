import { z } from "zod";

export const deletionRequestSchema = z.object({
  confirmationPhrase: z.literal("DELETE MY DATA"),
  reason: z.string().trim().max(500).optional(),
});
export type DeletionRequestInput = z.infer<typeof deletionRequestSchema>;

export const retentionSettingsSchema = z.object({
  dataRetentionDays: z.number().int().min(30).max(3650),
  aiRawDataRetentionDays: z.number().int().min(1).max(365),
});
export type RetentionSettingsInput = z.infer<typeof retentionSettingsSchema>;
