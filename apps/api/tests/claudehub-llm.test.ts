import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BASE_CASES,
  MODEL_CATALOG,
  MODEL_PROVIDERS,
  resolveProviderBaseUrl,
} from "@/features/assistant/models/registry";
import { runLlmRun } from "@/features/assistant/voice-input/validation-run/llm-run";
import {
  chatCompletion,
  chatCompletionWithFallback,
  claudeHubLlm,
  hasStreamRepetitionLoop,
  type ChatCompletionResult,
  type LlmCompletionFn,
} from "@/integrations/llm/openai-compatible-llm";
import type { LlmConfig } from "@/integrations/llm/config";
import { AdapterError, ConfigError } from "@/shared/lib/errors";

const primaryModel = MODEL_CATALOG["deepseek/deepseek-v4.1-flash-1017"];
const chain = BASE_CASES.transcriptStep.models;

const config: LlmConfig = {
  baseUrl: "https://claudehub.test/v1",
  apiKey: "test-claudehub-key",
  model: "deepseek-v4.1-flash-1017",
  temperature: 0,
  maxTokens: 4096,
  ttftTimeoutMs: 1000,
  idleTimeoutMs: 1000,
  retryAttempts: 3,
  maxRepairAttempts: 3,
  maxEdits: 200,
  maxEditLength: 2000,
  costPerMillionTokensUsd: 0.4,
  reasoningEffort: "medium",
  jsonMode: "json_object",
};

function successfulCompletion(model: string): ChatCompletionResult {
  return {
    rawContent: '{"edits":[]}',
    reasoning: null,
    model,
    usage: {
      costUsd: 0.0001,
      promptTokens: 10,
      completionTokens: 5,
      reasoningTokens: 0,
    },
  };
}

beforeEach(() => {
  vi.stubEnv("CLAUDEHUB_API_KEY", "test-claudehub-key");
  vi.stubEnv("CLAUDEHUB_BASE_URL", "https://claudehub.test/v1");
  vi.stubEnv("OPENROUTER_API_KEY", "test-openrouter-key");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("ClaudeHub SSE transport", () => {
  it("captures content, reasoning, usage, and cost for the primary DeepSeek model", async () => {
    const stream = [
      'data: {"model":"deepseek-v4.1-flash-1017","choices":[{"delta":{"reasoning":"check "}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"{\\"edits\\":[]}"}}]}\n\n',
      'data: {"choices":[],"usage":{"cost":0.00042,"prompt_tokens":150,"completion_tokens":200,"completion_tokens_details":{"reasoning_tokens":50}}}\n\n',
      "data: [DONE]\n\n",
    ].join("");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(stream, { headers: { "Content-Type": "text/event-stream" } }),
    );

    const result = await chatCompletion({
      messages: [{ role: "user", content: "test" }],
      config,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://claudehub.test/v1/chat/completions");
    const request = fetchMock.mock.calls[0][1];
    expect(request?.headers).toMatchObject({ Authorization: "Bearer test-claudehub-key" });
    expect(JSON.parse(request?.body as string)).toMatchObject({
      model: "deepseek-v4.1-flash-1017",
      stream: true,
      temperature: 0,
      max_tokens: 4096,
      reasoning_effort: "medium",
      response_format: { type: "json_object" },
    });
    expect(result).toMatchObject({
      rawContent: '{"edits":[]}',
      reasoning: "check ",
      model: "deepseek-v4.1-flash-1017",
      usage: {
        costUsd: 0.00042,
        promptTokens: 150,
        completionTokens: 200,
        reasoningTokens: 50,
      },
    });
  });

  it("routes Whisper and CommandRun models via OpenRouter and keeps transcriptStep on ClaudeHub", () => {
    expect(MODEL_PROVIDERS.openrouter.defaultApiBaseUrl).toBe("https://openrouter.ai/api/v1");
    expect(MODEL_CATALOG["openai/whisper-large-v3"].providerId).toBe("openrouter");
    expect(MODEL_CATALOG["deepseek-v4.1-flash-1017"].providerId).toBe("claudehub");
    expect(MODEL_CATALOG["deepseek/deepseek-v4.1-flash-1214"].providerId).toBe("openrouter");
    expect(MODEL_CATALOG["deepseek/deepseek-v4.1-flash-1017"].providerId).toBe("openrouter");
    expect(MODEL_CATALOG["z-ai/glm-5.3-flash"].providerId).toBe("openrouter");
    expect(MODEL_CATALOG).not.toHaveProperty("deepseek-v4.1-flash");

    vi.stubEnv("CLAUDEHUB_BASE_URL", "https://claudehub.test/v1/");
    expect(resolveProviderBaseUrl("claudehub")).toBe("https://claudehub.test/v1");
  });

  it("includes provider routing preferences in request body when providerRouting is configured", async () => {
    const stream = [
      'data: {"model":"deepseek/deepseek-v4.1-flash-1214","choices":[{"delta":{"content":"{\\"intent\\":\\"unknown\\"}"}}]}\n\n',
      "data: [DONE]\n\n",
    ].join("");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(stream, { headers: { "Content-Type": "text/event-stream" } }),
    );

    await chatCompletion({
      messages: [{ role: "user", content: "test" }],
      config: {
        ...config,
        baseUrl: "https://openrouter.test/v1",
        model: "deepseek/deepseek-v4.1-flash-1214",
        reasoningEffort: "none",
        providerRouting: {
          order: ["anyscale", "modelrun/fp4"],
          allow_fallbacks: false,
        },
      },
    });

    const parsedBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as Record<string, unknown>;
    expect(parsedBody.provider).toEqual({
      order: ["anyscale", "modelrun/fp4"],
      allow_fallbacks: false,
    });
    expect(parsedBody.reasoning).toEqual({ enabled: false });
    expect(parsedBody).not.toHaveProperty("reasoning_effort");

    fetchMock.mockResolvedValueOnce(
      new Response(stream, { headers: { "Content-Type": "text/event-stream" } }),
    );
    await chatCompletion({
      messages: [{ role: "user", content: "test" }],
      config: {
        ...config,
        baseUrl: "https://openrouter.test/v1",
        model: "z-ai/glm-5.3-flash",
        reasoningEffort: "none",
        mandatoryReasoning: true,
        providerRouting: {
          order: ["wafer/us", "pareto-inference/nvfp4"],
          allow_fallbacks: false,
        },
      },
    });
    const glmBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as Record<string, unknown>;
    expect(glmBody.reasoning).toEqual({ effort: "minimal" });
  });

  it("detects stream repetition loops and fails fast so fallback chain can swap models", async () => {
    const repeatedChunk = "повторяющийся фрагмент текста ";
    expect(hasStreamRepetitionLoop(repeatedChunk.repeat(6))).toBe(true);
    expect(hasStreamRepetitionLoop('{"intent":"task.create","projectId":null}')).toBe(false);

    const loopedStream = [
      ...Array.from({ length: 7 }, () =>
        `data: {"choices":[{"delta":{"content":${JSON.stringify(repeatedChunk)}}}]}\n\n`,
      ),
      "data: [DONE]\n\n",
    ].join("");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(loopedStream, { headers: { "Content-Type": "text/event-stream" } }),
    );

    await expect(
      chatCompletion({
        messages: [{ role: "user", content: "test" }],
        config,
      }),
    ).rejects.toMatchObject({ code: "llm_stream_loop", retryable: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("LLM fallback chain", () => {
  it("returns the primary response without calling fallback models", async () => {
    const calls: string[] = [];
    const complete: LlmCompletionFn = async (_messages, cfg) => {
      calls.push(cfg.model);
      return successfulCompletion(cfg.model);
    };

    const result = await chatCompletionWithFallback(
      { messages: [{ role: "user", content: "test" }] },
      complete,
    );

    expect(calls).toEqual([primaryModel.id]);
    expect(result.model).toBe(primaryModel.id);
    expect(result.fallbackUsed).toBe(false);
    expect(result.attemptedModels).toEqual([primaryModel.id]);
  });

  it("falls back to DS_1214 when the primary transcriptStep model fails", async () => {
    const calls: string[] = [];
    const complete: LlmCompletionFn = async (_messages, cfg) => {
      calls.push(cfg.model);
      if (cfg.model === primaryModel.id) {
        throw new AdapterError("llm_http_error", "primary failed", { status: 503 });
      }
      return successfulCompletion(cfg.model);
    };

    const result = await chatCompletionWithFallback(
      { messages: [{ role: "user", content: "test" }] },
      complete,
    );

    expect(calls).toEqual([primaryModel.id, "deepseek/deepseek-v4.1-flash-1214"]);
    expect(result.model).toBe("deepseek/deepseek-v4.1-flash-1214");
    expect(result.fallbackUsed).toBe(true);
    expect(result.attemptedModels).toEqual([primaryModel.id, "deepseek/deepseek-v4.1-flash-1214"]);
  });

  it("throws after all models in the chain are exhausted", async () => {
    const calls: string[] = [];
    const complete: LlmCompletionFn = async (_messages, cfg) => {
      calls.push(cfg.model);
      throw new AdapterError("llm_http_error", `${cfg.model} failed`, { status: 503 });
    };

    await expect(
      chatCompletionWithFallback({ messages: [{ role: "user", content: "test" }] }, complete),
    ).rejects.toThrow("z-ai/glm-5.3-flash failed");
    expect(calls).toEqual(chain.map((model) => model.id));
  });

  it("does not mask ConfigError with fallback", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "");
    const complete = vi.fn<LlmCompletionFn>();

    await expect(
      chatCompletionWithFallback({ messages: [{ role: "user", content: "test" }] }, complete),
    ).rejects.toBeInstanceOf(ConfigError);
    expect(complete).not.toHaveBeenCalled();
  });

  it("retries the primary model twice before switching to the next model", async () => {
    vi.useFakeTimers();
    let primaryAttempts = 0;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { model: string };
      if (body.model === primaryModel.id) {
        primaryAttempts++;
        return new Response("down", { status: 503 });
      }
      const stream = [
        `data: {"model":"${body.model}","choices":[{"delta":{"content":"{\\"edits\\":[]}"}}]}\n\n`,
        "data: [DONE]\n\n",
      ].join("");
      return new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
    });

    const promise = claudeHubLlm({ messages: [{ role: "user", content: "test" }] });
    await vi.advanceTimersByTimeAsync(1000);
    const result = await promise;

    expect(primaryAttempts).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.model).toBe("deepseek/deepseek-v4.1-flash-1214");
    expect(result.fallbackUsed).toBe(true);
  });

  it("falls back across the CommandRun OpenRouter chain (DS_1214 → DS_1017 → GLM) with provider routing", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-openrouter-key");
    const observed: Array<{ model: string; order?: readonly string[] }> = [];
    const complete: LlmCompletionFn = async (_messages, cfg) => {
      observed.push({ model: cfg.model, order: cfg.providerRouting?.order });
      if (cfg.model !== "z-ai/glm-5.3-flash") {
        throw new AdapterError("llm_http_error", `${cfg.model} down`, { status: 503 });
      }
      return successfulCompletion(cfg.model);
    };

    const result = await chatCompletionWithFallback(
      { messages: [{ role: "user", content: "test" }] },
      complete,
      BASE_CASES.commandRouter.models,
      { temperature: 0, jsonMode: "json_object", reasoningEffort: null },
    );

    expect(observed).toEqual([
      { model: "deepseek/deepseek-v4.1-flash-1214", order: ["anyscale", "modelrun/fp4"] },
      { model: "deepseek/deepseek-v4.1-flash-1017", order: ["sail-research", "cohere"] },
      { model: "z-ai/glm-5.3-flash", order: ["wafer/us", "pareto-inference/nvfp4"] },
    ]);
    expect(result.model).toBe("z-ai/glm-5.3-flash");
    expect(result.fallbackUsed).toBe(true);
  });

  it("returns llm_unavailable from runLlmRun when every model is exhausted", async () => {
    const calls: string[] = [];
    const complete: LlmCompletionFn = async (_messages, cfg) => {
      calls.push(cfg.model);
      throw new AdapterError("llm_http_error", "down", { status: 503 });
    };

    const result = await runLlmRun({
      text: "привет мир",
      promptText: "system",
      callModel: (input) => chatCompletionWithFallback(input, complete),
      config: { maxRepairAttempts: 3 },
    });

    expect(calls).toEqual(chain.map((model) => model.id));
    expect(result.status).toBe("reverted");
    expect(result.errorCode).toBe("llm_unavailable");
    expect(result.edits).toBeNull();
  });
});
