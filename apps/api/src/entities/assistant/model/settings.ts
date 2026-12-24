import { z } from "zod";

export const CONTEXT_TTL_DISABLED = 0;
export const DEFAULT_CONTEXT_TTL_MINUTES = 180;
export const ALLOWED_CONTEXT_TTL_MINUTES = [0, 60, 180, 300, 480] as const;

export type ContextTtlMinutes = (typeof ALLOWED_CONTEXT_TTL_MINUTES)[number];

export type AssistantSettingsResponse = {
  contextTtlMinutes: number;
};

export const updateAssistantSettingsSchema = z.object({
  contextTtlMinutes: z
    .number()
    .int()
    .refine(
      (value): value is ContextTtlMinutes =>
        (ALLOWED_CONTEXT_TTL_MINUTES as readonly number[]).includes(value),
      { message: "Недопустимое время памяти диалога" },
    ),
});
