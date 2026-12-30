import { describe, expect, it } from "vitest";
import { runVoiceRun } from "@/features/assistant/voice-input/voice-run";
import type {
  SttTranscriptionResult,
} from "@/features/assistant/voice-input/model/types";
import type { VoiceTranscriptEvent } from "@/features/assistant/voice-input/voice-run/types";

const longCleanTranscript =
  "привет мир это достаточно длинная фраза для проверки этапа валидации через языковую модель без пропуска по длине";

const sttResult: SttTranscriptionResult = {
  text: longCleanTranscript,
  modelId: "openai/whisper-large-v3",
  providerId: "openrouter",
  routingProvider: "deepinfra",
  usage: {
    costUsd: 0.0001,
    promptTokens: null,
    completionTokens: null,
    reasoningTokens: null,
    durationSeconds: 1.5,
  },
  requests: 1,
  attemptedProviders: ["deepinfra"],
  errors: [],
};

describe("runVoiceRun", () => {
  it("runs STT, notifies the observer, then validates and returns the complete typed stage result", async () => {
    const order: string[] = [];
    const events: VoiceTranscriptEvent[] = [];
    const result = await runVoiceRun({
      source: "voice",
      audio: Buffer.from("audio"),
      mimeType: "audio/wav",
      stt: {
        transcribeAudio: async () => {
          order.push("stt");
          return sttResult;
        },
      },
      observers: {
        onTranscript: async (event) => {
          order.push("observer");
          events.push(event);
        },
      },
      deps: {
        prompts: {
          getByName: async () => ({ text: "mini validation prompt", fileVersion: "2" }),
        },
        callModel: async ({ messages }) => {
          order.push("llm");
          expect(messages[0]?.content).toBe("mini validation prompt");
          return {
            rawContent: '{"edits":[{"input":"мир","replace":"земля"}]}',
            model: "deepseek-v4.1-flash-1017",
          };
        },
      },
    });

    expect(order).toEqual(["stt", "observer", "llm"]);
    expect(events).toHaveLength(1);
    expect(events[0]?.transcript).toBe(longCleanTranscript);
    expect(events[0]?.speechToText).toMatchObject({
      modelId: "openai/whisper-large-v3",
      providerId: "openrouter",
      routingProvider: "deepinfra",
      usage: { costUsd: 0.0001, durationSeconds: 1.5 },
      requests: 1,
      attemptedProviders: ["deepinfra"],
      errors: [],
    });
    expect(result.outcome).toBe("ok");
    expect(result.source).toBe("voice");
    expect(result.rawText).toBe(longCleanTranscript);
    expect(result.textAfter).toBe(longCleanTranscript.replace("мир", "земля"));
    expect(result.steps.speechToText).toEqual({
      status: "completed",
      transcript: longCleanTranscript,
      modelId: "openai/whisper-large-v3",
      providerId: "openrouter",
      routingProvider: "deepinfra",
      usage: sttResult.usage,
      requests: 1,
      attemptedProviders: ["deepinfra"],
      errors: [],
    });
    expect(result.steps.validationRun.steps.cleaner.text).toBeDefined();
    expect(result.steps.validationRun.steps.autofix.validation.ok).toBe(true);
    expect(result.steps.validationRun.steps.llmRun?.edits).toHaveLength(1);
    expect(result.steps.validationRun.steps.diffApply?.applied).toBe(1);
  });

  it("calls the observer before failing on an empty transcript and never calls validation", async () => {
    const events: VoiceTranscriptEvent[] = [];
    let llmCalled = false;

    await expect(
      runVoiceRun({
        source: "voice",
        audio: Buffer.from("audio"),
        mimeType: "audio/wav",
        stt: {
          transcribeAudio: async () => ({
            ...sttResult,
            text: "...",
            usage: { ...sttResult.usage, costUsd: 0.0002 },
          }),
        },
        observers: {
          onTranscript: async (event) => {
            events.push(event);
          },
        },
        deps: {
          prompts: { getByName: async () => ({ text: "prompt", fileVersion: "1" }) },
          callModel: async () => {
            llmCalled = true;
            return { rawContent: '{"edits":[]}' };
          },
        },
      }),
    ).rejects.toMatchObject({ code: "empty_transcript", transcript: "..." });

    expect(events).toHaveLength(1);
    expect(events[0]?.transcript).toBe("...");
    expect(events[0]?.speechToText.usage.costUsd).toBe(0.0002);
    expect(llmCalled).toBe(false);
  });

  it("throws stt_failed when the STT adapter fails", async () => {
    await expect(
      runVoiceRun({
        source: "voice",
        audio: Buffer.from("audio"),
        mimeType: "audio/wav",
        stt: {
          transcribeAudio: async () => {
            throw new Error("stt down");
          },
        },
      }),
    ).rejects.toMatchObject({ code: "stt_failed" });
  });

  it("always runs validation LLM for short voice transcripts (never skips voice)", async () => {
    let llmCalled = false;
    const result = await runVoiceRun({
      source: "voice",
      audio: Buffer.from("audio"),
      mimeType: "audio/wav",
      stt: {
        transcribeAudio: async () => ({
          ...sttResult,
          text: "завтракать в 3 купить линолеум",
        }),
      },
      deps: {
        prompts: { getByName: async () => ({ text: "prompt", fileVersion: "3" }) },
        callModel: async () => {
          llmCalled = true;
          return { rawContent: '{"edits":[{"input":"завтракать","replace":"завтра"}]}' };
        },
      },
    });

    expect(llmCalled).toBe(true);
    expect(result.textAfter).toBe("завтра в 3 купить линолеум");
  });

  it("skips STT for text input and bypasses validation LLM for clean short text <= 100 chars", async () => {
    let llmCalled = false;
    const result = await runVoiceRun({
      source: "text",
      text: "готовый текст",
      deps: {
        prompts: { getByName: async () => ({ text: "prompt", fileVersion: "1" }) },
        callModel: async () => {
          llmCalled = true;
          return { rawContent: '{"edits":[]}' };
        },
      },
    });

    expect(result.source).toBe("text");
    expect(result.steps.speechToText).toEqual({ status: "skipped", transcript: null });
    expect(result.textAfter).toBe("готовый текст");
    expect(llmCalled).toBe(false);
    expect(result.steps.validationRun.steps.llmRun).toBeNull();
  });
});
