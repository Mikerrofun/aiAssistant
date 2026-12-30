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

const normalizedLowercase = (value: unknown) =>
  typeof value === "string" ? value.trim().toLowerCase() : value;

const normalizedUppercase = (value: unknown) =>
  typeof value === "string" ? value.trim().toUpperCase() : value;

const routerProjectCandidateSchema = z.object({
  projectId: z.string().trim().min(1),
  confidence: z.preprocess(normalizedLowercase, z.enum(["high", "medium", "low"]).catch("medium")),
  reason: z
    .string()
    .nullable()
    .optional()
    .transform((value) => (typeof value === "string" ? value.trim() : "")),
});

export const routerOutputSchema = z.object({
  intent: z.preprocess(normalizedLowercase, z.enum(["task.create", "unknown"])),
  projectId: nullableTrimmedString,
  projectCandidates: z
    .array(routerProjectCandidateSchema)
    .nullable()
    .optional()
    .transform((items) => (items ?? []).slice(0, 2)),
  searchKeywords: z
    .string()
    .nullable()
    .optional()
    .transform((value) => (typeof value === "string" ? value.trim() : "")),
});

export const taskCreateLlmOutputSchema = z.object({
  title: nullableTrimmedString,
  description: nullableTrimmedString,
  owner: nullableTrimmedString,
  assignee: nullableTrimmedString,
  nextStep: nullableTrimmedString,
  dueDate: nullableTrimmedString,
  dueTime: nullableTrimmedString,
  dateApproximate: z
    .boolean()
    .nullable()
    .optional()
    .transform((value) => value === true),
  priority: z
    .preprocess(normalizedUppercase, z.enum(["NORMAL", "URGENT"]).nullable().optional())
    .transform((value) => value ?? "NORMAL"),
  clarificationQuestion: nullableTrimmedString,
});
