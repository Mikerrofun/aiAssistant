import { describe, expect, it } from "vitest";
import { applyReplaceEdits } from "@/features/assistant/voice-input/transcript-step/lib/apply-edits";
import { checkResponse } from "@/features/assistant/voice-input/transcript-step/lib/check-response";
import { runTranscriptStep } from "@/features/assistant/voice-input/transcript-step";
import type { ChatMessage } from "@/features/assistant/voice-input/transcript-step/types";

describe("applyReplaceEdits", () => {
  it("applies a unique replacement", () => {
    const result = applyReplaceEdits("привет мир", [{ input: "мир", replace: "вселенная" }]);
    expect(result.text).toBe("привет вселенная");
    expect(result.applied).toBe(1);
    expect(result.skipped).toEqual([]);
  });

  it("skips missing, ambiguous and empty inputs", () => {
    const result = applyReplaceEdits("привет мир мир", [
      { input: "нет", replace: "x" },
      { input: "мир", replace: "x" },
      { input: "", replace: "x" },
      { input: "привет", replace: "привет" },
    ]);
    expect(result.applied).toBe(0);
    expect(result.skipped.map((item) => item.reason)).toEqual(["not_found", "ambiguous", "invalid", "invalid"]);
    expect(result.text).toBe("привет мир мир");
  });

  it("sequential edits see previous changes", () => {
    const result = applyReplaceEdits("один два три", [
      { input: "один", replace: "раз" },
      { input: "раз два", replace: "раз-два" },
    ]);
    expect(result.text).toBe("раз-два три");
    expect(result.applied).toBe(2);
  });

  it("deletes with empty replace", () => {
    const result = applyReplaceEdits("привет мир", [{ input: " мир", replace: "" }]);
    expect(result.text).toBe("привет");
  });
});

describe("checkResponse", () => {
  it("accepts valid JSON", () => {
    const result = checkResponse('{"edits":[{"input":"мир","replace":"вселенная"}]}', "привет мир");
    expect(result).toEqual({ ok: true, edits: [{ input: "мир", replace: "вселенная" }] });
  });

  it("strips markdown fences", () => {
    const raw = '```json\n{"edits":[{"input":"мир","replace":"вселенная"}]}\n```';
    expect(checkResponse(raw, "привет мир").ok).toBe(true);
  });

  it("reports broken JSON", () => {
    const result = checkResponse("не json", "привет мир");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]).toContain("ответ не является валидным JSON");
    }
  });

  it("reports schema errors with path", () => {
    const result = checkResponse('{"edits":[{"input":"мир","replace":null}]}', "привет мир");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]).toContain("edits[0].replace");
      expect(result.errors[0]).toContain("null");
    }
  });

  it("passes applicable and non-applicable edits to the partial applicator", () => {
    const result = checkResponse(
      '{"edits":[{"input":"нет","replace":"x"},{"input":"мир","replace":"земля"}]}',
      "привет мир",
    );
    expect(result).toEqual({
      ok: true,
      edits: [
        { input: "нет", replace: "x" },
        { input: "мир", replace: "земля" },
      ],
    });

    const applied = applyReplaceEdits("привет мир", result.ok ? result.edits : []);
    expect(applied.text).toBe("привет земля");
    expect(applied.applied).toBe(1);
    expect(applied.skipped[0].reason).toBe("not_found");
  });
});

describe("runTranscriptStep", () => {
  it("returns accepted edits and captures usage and reasoning", async () => {
    let calls = 0;
    const result = await runTranscriptStep({
      text: "привет мир",
      promptText: "system",
      callModel: async () => {
        calls++;
        return {
          rawContent: '{"edits":[{"input":"мир","replace":"вселенная"}]}',
          model: "test-model",
          reasoning: "check",
          usage: {
            costUsd: 0.0001,
            promptTokens: 10,
            completionTokens: 5,
            reasoningTokens: 2,
          },
        };
      },
      config: { maxRepairAttempts: 3 },
    });

    expect(calls).toBe(1);
    expect(result.status).toBe("ok");
    expect(result.edits).toEqual([{ input: "мир", replace: "вселенная" }]);
    expect(result.attempts).toBe(1);
    expect(result.repairUsed).toBe(false);
    expect(result.model).toBe("test-model");
    expect(result.reasoningChars).toBe(5);
    expect(result.usage.costUsd).toBe(0.0001);
    expect(result.usage.requests).toBe(1);
  });

  it("keeps applied edits and repairs only rejected edits on updated text", async () => {
    const captured: ChatMessage[][] = [];
    let calls = 0;
    const result = await runTranscriptStep({
      text: "привет мир",
      promptText: "system",
      callModel: async ({ messages }) => {
        calls++;
        captured.push(messages.map((message) => ({ ...message })));
        if (calls === 1) {
          return {
            rawContent: '{"edits":[{"input":"нет","replace":"x"},{"input":"привет","replace":"здравствуйте"}]}',
          };
        }
        return { rawContent: '{"edits":[{"input":"мир","replace":"вселенная"}]}' };
      },
      config: { maxRepairAttempts: 3 },
    });

    expect(calls).toBe(2);
    expect(result.status).toBe("ok");
    expect(result.edits).toEqual([
      { input: "привет", replace: "здравствуйте" },
      { input: "мир", replace: "вселенная" },
    ]);
    expect(result.attempts).toBe(2);
    expect(result.repairUsed).toBe(true);
    expect(captured[1]).toHaveLength(4);
    expect(captured[1][2].role).toBe("assistant");
    expect(captured[1][3].role).toBe("user");
    expect(captured[1][3].content).toContain("not_found");
    expect(captured[1][3].content).toContain("здравствуйте мир");
    expect(captured[1][3].content).toContain('"input":"нет"');
    expect(captured[1][3].content).not.toContain('"input":"привет"');
  });

  it("returns a partial result after the retry limit while retaining accepted changes", async () => {
    const result = await runTranscriptStep({
      text: "фраза для очистки",
      promptText: "system",
      callModel: async () => ({
        rawContent: '{"edits":[{"input":"фраза","replace":"формулировка"},{"input":"нет1","replace":"x"},{"input":"нет2","replace":"y"}]}',
      }),
      config: { maxRepairAttempts: 1 },
    });

    expect(result.status).toBe("partial");
    expect(result.edits).toEqual([{ input: "фраза", replace: "формулировка" }]);
    expect(result.errorCode).toBe("llm_partial_edits");
  });

  it("reverts after three invalid responses", async () => {
    let calls = 0;
    const result = await runTranscriptStep({
      text: "привет мир",
      promptText: "system",
      callModel: async () => {
        calls++;
        return { rawContent: "сломано" };
      },
      config: { maxRepairAttempts: 3 },
    });
    expect(calls).toBe(3);
    expect(result.status).toBe("reverted");
    expect(result.edits).toBeNull();
    expect(result.attempts).toBe(3);
    expect(result.repairUsed).toBe(true);
    expect(result.errorCode).toBe("llm_invalid_response");
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("reports unavailable when transport fails", async () => {
    const result = await runTranscriptStep({
      text: "привет мир",
      promptText: "system",
      callModel: async () => {
        throw new Error("network");
      },
      config: { maxRepairAttempts: 3 },
    });
    expect(result.status).toBe("reverted");
    expect(result.errorCode).toBe("llm_unavailable");
    expect(result.edits).toBeNull();
  });
});
