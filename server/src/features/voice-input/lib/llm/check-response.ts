import { countOccurrences } from "../diff/apply-edits";
import type { LlmEdit } from "../../model/types";
import { createLlmEditsSchema, formatZodIssues, type LlmEditSchemaLimits } from "./schema";

export type CheckResponseResult =
  | { ok: true; edits: LlmEdit[] }
  | { ok: false; errors: string[] };

function stripMarkdownFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?[ \t]*\n?([\s\S]*?)\n?```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

function tryParseJson(value: string): { ok: true; parsed: unknown } | { ok: false; reason: string } {
  try {
    return { ok: true, parsed: JSON.parse(value) };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "неизвестная ошибка" };
  }
}

export function parseResponseJson(
  rawContent: string,
): { ok: true; value: unknown } | { ok: false; error: string } {
  const stripped = stripMarkdownFence(rawContent);
  const direct = tryParseJson(stripped);
  if (direct.ok) return { ok: true, value: direct.parsed };

  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  if (start !== -1 && end > start) {
    const inner = tryParseJson(stripped.slice(start, end + 1));
    if (inner.ok) return { ok: true, value: inner.parsed };
  }

  return { ok: false, error: `ответ не является валидным JSON: ${direct.reason}` };
}

export function checkResponse(
  rawContent: string,
  text: string,
  limits: Partial<LlmEditSchemaLimits> = {},
): CheckResponseResult {
  const parsed = parseResponseJson(rawContent);
  if (!parsed.ok) {
    return { ok: false, errors: [parsed.error] };
  }

  const schema = createLlmEditsSchema(limits);
  const validated = schema.safeParse(parsed.value);
  if (!validated.success) {
    return { ok: false, errors: formatZodIssues(validated.error) };
  }

  const errors: string[] = [];
  validated.data.edits.forEach((edit, index) => {
    const occurrences = countOccurrences(text, edit.input);
    if (occurrences === 0) {
      errors.push(`edits[${index}].input: фрагмент не найден в тексте дословно`);
      return;
    }
    if (occurrences > 1) {
      errors.push(`edits[${index}].input: фрагмент встречается несколько раз, уточни его`);
      return;
    }
    if (edit.input === edit.replace) {
      errors.push(`edits[${index}]: правка ничего не меняет, убери её`);
    }
  });

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, edits: validated.data.edits };
}
