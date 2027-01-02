import type { LlmUsage } from "@/features/assistant/models/types";
import { BASE_CASES, type ModelCase, type ModelDefinition } from "@/features/assistant/models/registry";
import {
  getLlmConfig,
  getLlmConfigForModel,
  type LlmConfig,
  type LlmConfigOverrides,
} from "./config";
import type { ChatMessage, LlmCallModel } from "@/features/assistant/voice-input/validation-run/llm-run/types";
import { extractErrorMeta, recordError } from "@/shared/lib/error-logger";
import { AdapterError, ConfigError } from "@/shared/lib/errors";
import { withRetry } from "@/shared/lib/retry";

export type ChatCompletionResult = {
  rawContent: string;
  reasoning: string | null;
  model: string | null;
  usage: LlmUsage;
  attemptedModels?: string[];
  fallbackUsed?: boolean;
};

type ClaudeHubChunk = {
  model?: unknown;
  error?: { message?: unknown };
  choices?: Array<{
    delta?: {
      content?: unknown;
      reasoning?: unknown;
      reasoning_content?: unknown;
    };
  }>;
  usage?: {
    cost?: unknown;
    prompt_tokens?: unknown;
    completion_tokens?: unknown;
    input_tokens?: unknown;
    output_tokens?: unknown;
    completion_tokens_details?: { reasoning_tokens?: unknown };
  };
};

function nonNegativeNumber(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function mergeUsage(current: LlmUsage, next: LlmUsage): LlmUsage {
  return {
    costUsd: next.costUsd ?? current.costUsd,
    promptTokens: next.promptTokens ?? current.promptTokens,
    completionTokens: next.completionTokens ?? current.completionTokens,
    reasoningTokens: next.reasoningTokens ?? current.reasoningTokens,
  };
}

function usageFromChunk(value: ClaudeHubChunk["usage"], config: LlmConfig): LlmUsage | null {
  if (!value) return null;

  const providerCost = nonNegativeNumber(value.cost);
  const promptTokens = nonNegativeNumber(value.prompt_tokens ?? value.input_tokens);
  const completionTokens = nonNegativeNumber(value.completion_tokens ?? value.output_tokens);
  const reasoningTokens = nonNegativeNumber(value.completion_tokens_details?.reasoning_tokens);
  const estimatedCost = promptTokens !== null && completionTokens !== null
    ? ((promptTokens + completionTokens) / 1_000_000) * config.costPerMillionTokensUsd
    : null;

  return {
    costUsd: providerCost ?? estimatedCost,
    promptTokens,
    completionTokens,
    reasoningTokens,
  };
}

const STREAM_LOOP_MIN_CHARS = 180;
const STREAM_LOOP_TAIL_WINDOW = 1600;
const STREAM_LOOP_MIN_PATTERN = 20;
const STREAM_LOOP_MAX_PATTERN = 200;
const STREAM_LOOP_REPEATS = 6;

// Detects degenerate token repetition loops mid-stream so the transport aborts
// early and lets chatCompletionWithFallback swap to the next fallback model.
export function hasStreamRepetitionLoop(text: string): boolean {
  if (text.length < STREAM_LOOP_MIN_CHARS) return false;
  const tail = text.slice(-STREAM_LOOP_TAIL_WINDOW);
  const maxLen = Math.min(STREAM_LOOP_MAX_PATTERN, Math.floor(tail.length / STREAM_LOOP_REPEATS));
  for (let len = STREAM_LOOP_MIN_PATTERN; len <= maxLen; len++) {
    const pattern = tail.slice(-len);
    if (!pattern.trim()) continue;
    let matched = 1;
    for (let rep = 2; rep <= STREAM_LOOP_REPEATS; rep++) {
      const start = tail.length - len * rep;
      if (start < 0 || tail.slice(start, start + len) !== pattern) break;
      matched = rep;
    }
    if (matched >= STREAM_LOOP_REPEATS) return true;
  }
  return false;
}

async function requestCompletion(config: LlmConfig, messages: ChatMessage[]): Promise<ChatCompletionResult> {
  const controller = new AbortController();
  let timeoutPhase: "ttft" | "idle" | null = null;
  let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    timeoutPhase = "ttft";
    controller.abort();
  }, config.ttftTimeoutMs);

  const startIdleTimeout = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timeoutPhase = "idle";
      controller.abort();
    }, config.idleTimeoutMs);
  };

  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({
        model: config.model,
        temperature: config.temperature,
        max_tokens: config.maxTokens,
        messages,
        stream: true,
        ...(config.reasoningEffort === "none"
          ? {
              reasoning: config.mandatoryReasoning
                ? { effort: "minimal" }
                : { enabled: false },
            }
          : config.reasoningEffort
            ? { reasoning_effort: config.reasoningEffort }
            : {}),
        ...(config.jsonMode ? { response_format: { type: config.jsonMode } } : {}),
        ...(config.providerRouting ? { provider: config.providerRouting } : {}),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new AdapterError("llm_http_error", "ClaudeHub request failed", { status: response.status });
    }
    if (!response.body) {
      throw new AdapterError("empty_model_response", "ClaudeHub returned no stream", { retryable: true });
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let dataLines: string[] = [];
    let rawContent = "";
    let reasoning = "";
    let model: string | null = null;
    let usage: LlmUsage = {
      costUsd: null,
      promptTokens: null,
      completionTokens: null,
      reasoningTokens: null,
    };
    let receivedToken = false;
    let streamDone = false;

    const processEvent = () => {
      if (dataLines.length === 0) return;
      const data = dataLines.join("\n").trim();
      dataLines = [];
      if (!data) return;
      if (data === "[DONE]") {
        streamDone = true;
        return;
      }

      let chunk: ClaudeHubChunk;
      try {
        chunk = JSON.parse(data) as ClaudeHubChunk;
      } catch {
        throw new AdapterError("invalid_model_body", "ClaudeHub returned malformed SSE data", { retryable: true });
      }

      if (chunk.error) {
        throw new AdapterError("llm_stream_error", "ClaudeHub reported a stream error", { retryable: true });
      }
      if (typeof chunk.model === "string") model = chunk.model;

      const delta = chunk.choices?.[0]?.delta;
      const content = typeof delta?.content === "string" ? delta.content : "";
      const reasoningDelta = [delta?.reasoning, delta?.reasoning_content]
        .filter((part): part is string => typeof part === "string")
        .join("");

      if (content || reasoningDelta) {
        if (!receivedToken) {
          receivedToken = true;
          startIdleTimeout();
        } else {
          startIdleTimeout();
        }
      }
      rawContent += content;
      reasoning += reasoningDelta;

      if (
        (content && hasStreamRepetitionLoop(rawContent)) ||
        (reasoningDelta && hasStreamRepetitionLoop(reasoning))
      ) {
        controller.abort();
        throw new AdapterError("llm_stream_loop", "LLM stream repetition loop detected", {
          retryable: false,
        });
      }

      const nextUsage = usageFromChunk(chunk.usage, config);
      if (nextUsage) usage = mergeUsage(usage, nextUsage);
    };

    const processLine = (line: string) => {
      const normalized = line.endsWith("\r") ? line.slice(0, -1) : line;
      if (normalized === "") {
        processEvent();
        return;
      }
      if (normalized.startsWith(":")) return;
      if (normalized.startsWith("data:")) {
        dataLines.push(normalized.slice(5).replace(/^ /, ""));
      }
    };

    while (!streamDone) {
      const { done, value } = await reader.read();
      if (value) buffer += decoder.decode(value, { stream: true });
      if (done) {
        buffer += decoder.decode();
        if (buffer) processLine(buffer);
        processEvent();
        break;
      }

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        processLine(line);
        if (streamDone) break;
      }
    }

    if (!rawContent.trim()) {
      throw new AdapterError("empty_model_response", "ClaudeHub returned empty content", { retryable: true });
    }

    return {
      rawContent,
      reasoning: reasoning || null,
      model: model ?? config.model,
      usage,
    };
  } catch (error) {
    if (timeoutPhase) {
      const phaseLabel = timeoutPhase === "ttft" ? "time to first token" : "stream idle";
      throw new AdapterError("llm_timeout", `ClaudeHub ${phaseLabel} timeout`, { retryable: true, cause: error });
    }
    if (error instanceof AdapterError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new AdapterError("llm_aborted", "ClaudeHub request aborted", { retryable: true, cause: error });
    }
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function chatCompletion(input: {
  messages: ChatMessage[];
  config?: LlmConfig;
}): Promise<ChatCompletionResult> {
  const config = input.config ?? getLlmConfig();
  return withRetry(() => requestCompletion(config, input.messages), {
    attempts: config.retryAttempts,
    errorContext: {
      source: "llm",
      details: {
        model: config.model,
      },
    },
  });
}

export type LlmCompletionFn = (
  messages: ChatMessage[],
  config: LlmConfig,
) => Promise<ChatCompletionResult>;

export async function chatCompletionWithFallback(
  input: { messages: ChatMessage[] },
  complete: LlmCompletionFn = (messages, config) => chatCompletion({ messages, config }),
  models: readonly ModelDefinition[] = BASE_CASES.transcriptStep.models,
  configOverrides?: LlmConfigOverrides,
): Promise<ChatCompletionResult> {
  if (models.length === 0) {
    throw new ConfigError("Не задана цепочка LLM-моделей");
  }

  const attemptedModels: string[] = [];
  let lastError: unknown;

  for (let index = 0; index < models.length; index++) {
    const model = models[index];
    attemptedModels.push(model.id);
    try {
      const config = getLlmConfigForModel(model, configOverrides);
      const result = await complete(input.messages, config);
      return {
        ...result,
        model: result.model ?? model.id,
        attemptedModels: [...attemptedModels],
        fallbackUsed: index > 0,
      };
    } catch (error) {
      if (error instanceof ConfigError) throw error;
      lastError = error;
      const meta = extractErrorMeta(error);
      const hasFallback = index < models.length - 1;
      recordError({
        source: "llm",
        code: meta.code,
        message: meta.message,
        severity: hasFallback ? "warn" : "error",
        details: {
          ...meta.details,
          model: model.id,
          providerId: model.providerId,
          attemptIndex: index + 1,
          totalModels: models.length,
          fallbackToNext: hasFallback,
        },
      });
    }
  }

  throw lastError ?? new Error("llm_unavailable");
}

export function createLlmCallerForCase(
  modelCase: ModelCase,
  overrides?: LlmConfigOverrides,
): LlmCallModel {
  return async (input) => {
    return chatCompletionWithFallback(
      { messages: input.messages },
      undefined,
      BASE_CASES[modelCase].models,
      overrides,
    );
  };
}

export const TRANSCRIPT_STEP_LLM_OVERRIDES: LlmConfigOverrides = {
  temperature: 0,
  ttftTimeoutMs: 15_000,
  idleTimeoutMs: 15_000,
  retryAttempts: 2,
  reasoningEffort: "none",
};

export const claudeHubLlm: LlmCallModel = createLlmCallerForCase(
  "transcriptStep",
  TRANSCRIPT_STEP_LLM_OVERRIDES,
);
