import { afterEach, describe, expect, it, vi } from "vitest";
import { MODEL_CATALOG, MODEL_PROVIDERS, resolveProviderBaseUrl } from "@/features/assistant/models/registry";
import { chatCompletion } from "@/integrations/llm/openai-compatible-llm";
import type { LlmConfig } from "@/integrations/llm/config";

const config: LlmConfig = {
  baseUrl: "https://claudehub.test/v1",
  apiKey: "test-claudehub-key",
  model: MODEL_CATALOG["deepseek-v4.1-flash"].id,
  temperature: 0,
  maxTokens: 4096,
  ttftTimeoutMs: 1000,
  idleTimeoutMs: 1000,
  maxRepairAttempts: 3,
  maxEdits: 200,
  maxEditLength: 2000,
  costPerMillionTokensUsd: 0.4,
  reasoningEffort: "medium",
  jsonMode: "json_object",
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ClaudeHub SSE transport", () => {
  it("uses ClaudeHub for DeepSeek and captures content, reasoning, usage, and cost", async () => {
    const stream = [
      'data: {"model":"deepseek-v4.1-flash","choices":[{"delta":{"reasoning":"check "}}]}\n\n',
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
      model: "deepseek-v4.1-flash",
      stream: true,
      temperature: 0,
      max_tokens: 4096,
      reasoning_effort: "medium",
      response_format: { type: "json_object" },
    });
    expect(result).toMatchObject({
      rawContent: '{"edits":[]}',
      reasoning: "check ",
      model: "deepseek-v4.1-flash",
      usage: {
        costUsd: 0.00042,
        promptTokens: 150,
        completionTokens: 200,
        reasoningTokens: 50,
      },
    });
  });

  it("keeps OpenRouter dedicated to Whisper transcription and reads provider URLs from env", () => {
    expect(MODEL_PROVIDERS.openrouter.defaultApiBaseUrl).toBe("https://openrouter.ai/api/v1");
    expect(MODEL_CATALOG["openai/whisper-large-v3"].providerId).toBe("openrouter");
    expect(MODEL_CATALOG["deepseek-v4.1-flash"].providerId).toBe("claudehub");

    vi.stubEnv("CLAUDEHUB_BASE_URL", "https://claudehub.test/v1/");
    expect(resolveProviderBaseUrl("claudehub")).toBe("https://claudehub.test/v1");
    vi.unstubAllEnvs();
  });
});
