import { z } from "zod";

const nullableTrimmedString = z
  .string()
  .nullable()
  .optional()
  .transform((value) => {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  });

const routerProjectCandidateSchema = z.object({
  projectId: z.string().trim().min(1),
  confidence: z.enum(["high", "medium", "low"]).catch("medium"),
  reason: z
    .string()
    .nullable()
    .optional()
    .transform((value) => (typeof value === "string" ? value.trim() : "")),
});

export const routerOutputSchema = z.object({
  intent: z.enum(["task.create", "unknown"]),
  projectId: nullableTrimmedString,
  projectCandidates: z
    .array(routerProjectCandidateSchema)
    .optional()
    .default([])
    .transform((items) => items.slice(0, 2)),
  searchKeywords: z
    .string()
    .nullable()
    .optional()
    .transform((value) => (typeof value === "string" ? value.trim() : "")),
});

export const taskCreateLlmOutputSchema = z.object({
  title: nullableTrimmedString,
  description: nullableTrimmedString,
  dueDate: nullableTrimmedString,
  dueTime: nullableTrimmedString,
  dateApproximate: z
    .boolean()
    .nullable()
    .optional()
    .transform((value) => value === true),
  priority: z
    .enum(["NORMAL", "URGENT"])
    .nullable()
    .optional()
    .transform((value) => value ?? "NORMAL"),
  clarificationQuestion: nullableTrimmedString,
});
