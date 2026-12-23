import { describe, expect, it } from "vitest";
import { runVoiceRun } from "@/features/assistant/voice-input/voice-run";

describe("runVoiceRun", () => {
  it("runs STT before validation and returns the complete typed stage result", async () => {
    const order: string[] = [];
    const result = await runVoiceRun({
      source: "voice",
      audio: Buffer.from("audio"),
      mimeType: "audio/wav",
      stt: {
        transcribeAudio: async () => {
          order.push("stt");
          return "привет мир";
        },
      },
      deps: {
        prompts: {
          getByName: async () => ({ text: "mini validation prompt", fileVersion: "2" }),
        },
        callModel: async ({ messages }) => {
          order.push("llm");
          expect(messages[0]?.content).toBe("mini validation prompt");
          return { rawContent: '{"edits":[{"input":"мир","replace":"земля"}]}' };
        },
      },
    });

    expect(order).toEqual(["stt", "llm"]);
    expect(result.outcome).toBe("ok");
    expect(result.source).toBe("voice");
    expect(result.rawText).toBe("привет мир");
    expect(result.textAfter).toBe("привет земля");
    expect(result.steps.speechToText.status).toBe("completed");
    expect(result.steps.validationRun.steps.cleaner.text).toBeDefined();
    expect(result.steps.validationRun.steps.autofix.validation.ok).toBe(true);
    expect(result.steps.validationRun.steps.llmRun?.edits).toHaveLength(1);
    expect(result.steps.validationRun.steps.diffApply?.applied).toBe(1);
  });

  it("skips STT for text input", async () => {
    const result = await runVoiceRun({
      source: "text",
      text: "готовый текст",
      deps: {
        prompts: { getByName: async () => ({ text: "prompt", fileVersion: "1" }) },
        callModel: async () => ({ rawContent: '{"edits":[]}' }),
      },
    });

    expect(result.source).toBe("text");
    expect(result.steps.speechToText).toEqual({ status: "skipped", transcript: null });
    expect(result.textAfter).toBe("готовый текст");
  });
});
