import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  parseSttUsage,
  whisperStt,
} from "@/integrations/stt/whisper-stt";

type SttRequestBody = {
  model: string;
  input_audio: { data: string; format: string };
  language?: string;
  response_format?: string;
  provider: { only: string[]; allow_fallbacks: boolean };
};

beforeEach(() => {
  vi.stubEnv("OPENROUTER_API_KEY", "test-openrouter-key");
  vi.stubEnv("OPENROUTER_BASE_URL", "https://openrouter.test/api/v1");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("whisperStt fallback chain", () => {
  it("falls back to Together after DeepInfra failure and maps usage from the response", async () => {
    const bodies: SttRequestBody[] = [];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as SttRequestBody;
      bodies.push(body);
      if (bodies.length === 1) {
        return new Response("provider down", { status: 502 });
      }
      return new Response(
        JSON.stringify({
          text: " привет мир ",
          usage: { seconds: 2.5, cost: 0.0001, input_tokens: 10, output_tokens: 5 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const result = await whisperStt.transcribeAudio({
      audio: Buffer.from("audio"),
      mimeType: "audio/webm",
      durationMs: 2500,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe("https://openrouter.test/api/v1/audio/transcriptions");
    expect(bodies[0]).toMatchObject({
      model: "openai/whisper-large-v3",
      input_audio: { format: "webm" },
      provider: { only: ["deepinfra"], allow_fallbacks: false },
    });
    expect(bodies[1]).toMatchObject({
      model: "openai/whisper-large-v3",
      provider: { only: ["together"], allow_fallbacks: false },
    });
    expect(result).toMatchObject({
      text: "привет мир",
      modelId: "openai/whisper-large-v3",
      providerId: "openrouter",
      routingProvider: "together",
      requests: 2,
      attemptedProviders: ["deepinfra", "together"],
    });
    expect(result.usage).toEqual({
      costUsd: 0.0001,
      promptTokens: 10,
      completionTokens: 5,
      reasoningTokens: null,
      durationSeconds: 2.5,
    });
    expect(result.errors).toEqual(["stt_http_error"]);
  });

  it("uses the documented JSON input_audio body with explicit provider routing", async () => {
    const bodies: SttRequestBody[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)) as SttRequestBody);
      return new Response(JSON.stringify({ text: "ok", usage: { seconds: 1, cost: 0.0000075 } }), {
        status: 200,
      });
    });

    await whisperStt.transcribeAudio({
      audio: Buffer.from("hello"),
      mimeType: "audio/wav; codecs=1",
      durationMs: 1000,
    });

    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toEqual({
      model: "openai/whisper-large-v3",
      input_audio: { data: Buffer.from("hello").toString("base64"), format: "wav" },
      language: "ru",
      response_format: "json",
      provider: { only: ["deepinfra"], allow_fallbacks: false },
    });
  });

  it("treats an empty transcript as a candidate failure and continues the chain", async () => {
    const bodies: SttRequestBody[] = [];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)) as SttRequestBody);
      if (bodies.length === 1) {
        return new Response(JSON.stringify({ text: "   " }), { status: 200 });
      }
      return new Response(JSON.stringify({ text: "готово", usage: { seconds: 1 } }), { status: 200 });
    });

    const result = await whisperStt.transcribeAudio({
      audio: Buffer.from("audio"),
      mimeType: "audio/ogg",
      durationMs: 1500,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(bodies[0]?.provider.only).toEqual(["deepinfra"]);
    expect(bodies[1]?.provider.only).toEqual(["together"]);
    expect(result.text).toBe("готово");
    expect(result.routingProvider).toBe("together");
    expect(result.usage).toEqual({
      costUsd: null,
      promptTokens: null,
      completionTokens: null,
      reasoningTokens: null,
      durationSeconds: 1,
    });
  });

  it("tries the turbo model at DeepInfra last and throws when all candidates fail", async () => {
    const bodies: SttRequestBody[] = [];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)) as SttRequestBody);
      return new Response("down", { status: 503 });
    });

    await expect(
      whisperStt.transcribeAudio({
        audio: Buffer.from("audio"),
        mimeType: "audio/mpeg",
      }),
    ).rejects.toMatchObject({ code: "stt_http_error", status: 503 });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(bodies.map((body) => [body.model, body.provider.only[0]])).toEqual([
      ["openai/whisper-large-v3", "deepinfra"],
      ["openai/whisper-large-v3", "together"],
      ["openai/whisper-large-v3-turbo", "deepinfra"],
    ]);
  });

  it("keeps the run alive when usage is missing or malformed", () => {
    expect(parseSttUsage(undefined, 1500)).toEqual({
      costUsd: null,
      promptTokens: null,
      completionTokens: null,
      reasoningTokens: null,
      durationSeconds: 1.5,
    });
    expect(parseSttUsage({ cost: "bad", seconds: "also-bad" })).toEqual({
      costUsd: null,
      promptTokens: null,
      completionTokens: null,
      reasoningTokens: null,
      durationSeconds: null,
    });
  });
});
