import type { ZodType, ZodTypeDef } from "zod";
import type { ChatMessage, LlmCallModel } from "@/features/assistant/voice-input/validation-run/llm-run/types";
import { extractErrorMeta, recordError } from "@/shared/lib/error-logger";
import { CommandPipelineError, ConfigError } from "@/shared/lib/errors";
import { COMMAND_JSON_MAX_ATTEMPTS } from "../model/config";
import { extractJsonObject } from "./json-extract";

export type StructuredLlmResult<T> = {
  data: T;
  costUsd: number | null;
  errors: string[];
};

function addNullableCost(current: number | null, next: number | null | undefined): number | null {
  if (next === null || next === undefined) return current;
  return (current ?? 0) + next;
}

export async function callStructuredLlm<T>(input: {
  messages: ChatMessage[];
  schema: ZodType<T, ZodTypeDef, unknown>;
  callModel: LlmCallModel;
  stageLabel: string;
  maxAttempts?: number;
}): Promise<StructuredLlmResult<T>> {
  const maxAttempts = Math.max(1, input.maxAttempts ?? COMMAND_JSON_MAX_ATTEMPTS);
  const messages: ChatMessage[] = [...input.messages];
  const errors: string[] = [];
  let costUsd: number | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let rawContent = "";
    try {
      const response = await input.callModel({ messages });
      rawContent = response.rawContent;
      costUsd = addNullableCost(costUsd, response.usage?.costUsd);
    } catch (error) {
      if (error instanceof ConfigError) throw error;
      const meta = extractErrorMeta(error);
      recordError({
        source: "llm",
        stage: input.stageLabel,
        code: meta.code,
        message: `${input.stageLabel}: LLM call failed (${meta.message})`,
        severity: "error",
        details: {
          ...meta.details,
          attempt,
          maxAttempts,
        },
      });
      throw new CommandPipelineError(
        "command_failed",
        `${input.stageLabel}: LLM call failed (${error instanceof Error ? error.message : "unknown"})`,
      );
    }

    try {
      const parsedJson = extractJsonObject(rawContent);
      const validated = input.schema.safeParse(parsedJson);
      if (validated.success) {
        return { data: validated.data, costUsd, errors };
      }

      const issues = validated.error.issues
        .slice(0, 4)
        .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
        .join("; ");
      errors.push("invalid_schema");
      recordError({
        source: "llm",
        stage: input.stageLabel,
        code: "invalid_schema",
        message: `${input.stageLabel}: schema validation failed (${issues})`,
        severity: attempt < maxAttempts ? "warn" : "error",
        details: {
          attempt,
          maxAttempts,
          issues,
        },
      });
      if (attempt < maxAttempts) {
        messages.push({ role: "assistant", content: rawContent });
        messages.push({
          role: "user",
          content: `Ответ не прошёл проверку схемы (${issues}). Верни только валидный JSON строго по схеме, без пояснений.`,
        });
      }
    } catch (parseError) {
      errors.push("invalid_json");
      recordError({
        source: "llm",
        stage: input.stageLabel,
        code: "invalid_json",
        message: `${input.stageLabel}: invalid JSON response`,
        severity: attempt < maxAttempts ? "warn" : "error",
        details: {
          attempt,
          maxAttempts,
          parseError: parseError instanceof Error ? parseError.message : String(parseError),
        },
      });
      if (attempt < maxAttempts) {
        messages.push({ role: "assistant", content: rawContent });
        messages.push({
          role: "user",
          content: "Ответ не является корректным JSON. Верни только один валидный JSON-объект строго по схеме.",
        });
      }
    }
  }

  throw new CommandPipelineError(
    "command_failed",
    `${input.stageLabel}: failed to obtain valid structured JSON after ${maxAttempts} attempts`,
  );
}
