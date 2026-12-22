import { z } from "zod";

export const DEFAULT_MAX_EDITS = 200;
export const DEFAULT_MAX_EDIT_LENGTH = 2000;

export type LlmEditSchemaLimits = {
  maxEdits: number;
  maxEditLength: number;
};

export function createLlmEditsSchema(limits: Partial<LlmEditSchemaLimits> = {}) {
  const maxEdits = limits.maxEdits ?? DEFAULT_MAX_EDITS;
  const maxEditLength = limits.maxEditLength ?? DEFAULT_MAX_EDIT_LENGTH;

  const editSchema = z.object({
    input: z.string().min(1).max(maxEditLength),
    replace: z.string().max(maxEditLength),
  });

  return z.object({
    edits: z.array(editSchema).max(maxEdits),
  });
}

export type LlmEditsResponse = z.infer<ReturnType<typeof createLlmEditsSchema>>;

const TYPE_LABELS: Record<string, string> = {
  string: "строка",
  array: "массив",
  object: "объект",
  number: "число",
  boolean: "логическое значение",
  null: "null",
  undefined: "undefined",
};

function typeLabel(value: string | undefined): string {
  if (!value) return "неизвестный тип";
  return TYPE_LABELS[value] ?? value;
}

function formatPath(path: (string | number)[]): string {
  if (path.length === 0) return "ответ";
  let result = "";
  for (const segment of path) {
    if (typeof segment === "number") result += `[${segment}]`;
    else result += result ? `.${segment}` : segment;
  }
  return result;
}

export function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = formatPath(issue.path);
    if (issue.code === "invalid_type") {
      return `${path}: ожидается ${typeLabel(issue.expected)}, получено ${typeLabel(issue.received)}`;
    }
    if (issue.code === "too_small") {
      return `${path}: значение слишком короткое (минимум ${String(issue.minimum)})`;
    }
    if (issue.code === "too_big") {
      return `${path}: значение слишком длинное (максимум ${String(issue.maximum)})`;
    }
    return `${path}: ${issue.message}`;
  });
}
