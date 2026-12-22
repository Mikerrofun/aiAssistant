import { AdapterError } from "@/shared/lib/errors";
import { withRetry } from "@/shared/lib/retry";
import type { ChatMessage, LlmCallModel } from "@/features/voice-input/model/types";
import { getLlmConfig, type LlmConfig } from "./config";

export type ChatCompletionResult = {
  rawContent: string;
  model: string | null;
  usage?: unknown;
};

async function requestCompletion(config: LlmConfig, messages: ChatMessage[]): Promise<ChatCompletionResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);

  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;

    const payload: Record<string, unknown> = {
      model: config.model,
      temperature: config.temperature,
      messages,
    };
    if (config.jsonMode) {
      payload.response_format = { type: config.jsonMode };
    }

    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new AdapterError("llm_http_error", "LLM request failed", { status: response.status });
    }

    const body = await response.text();
    if (!body.trim()) {
      throw new AdapterError("empty_model_response", "LLM returned empty body", { retryable: true });
    }

    let parsed: {
      model?: unknown;
      usage?: unknown;
      choices?: { message?: { content?: unknown } }[];
    };
    try {
      parsed = JSON.parse(body);
    } catch {
      throw new AdapterError("invalid_model_body", "LLM returned non-JSON body", { retryable: true });
    }

    const content = parsed.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new AdapterError("empty_model_response", "LLM returned empty content", { retryable: true });
    }

    return {
      rawContent: content,
      model: typeof parsed.model === "string" ? parsed.model : config.model,
      usage: parsed.usage,
    };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      const timeoutError = new Error("LLM request timeout");
      timeoutError.name = "TimeoutError";
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function chatCompletion(input: {
  messages: ChatMessage[];
  config?: LlmConfig;
}): Promise<ChatCompletionResult> {
  const config = input.config ?? getLlmConfig();
  return withRetry(() => requestCompletion(config, input.messages));
}

export const openAiCompatibleLlm: LlmCallModel = (input) => chatCompletion({ messages: input.messages });
