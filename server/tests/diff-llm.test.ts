import { describe, expect, it } from "vitest";
import { applyReplaceEdits } from "@/features/voice-input/lib/diff/apply-edits";
import { checkResponse } from "@/features/voice-input/lib/llm/check-response";
import { runLlmCleanup } from "@/features/voice-input/lib/llm";
import type { ChatMessage } from "@/features/voice-input/model/types";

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
    ]);
    expect(result.applied).toBe(0);
    expect(result.skipped.map((item) => item.reason)).toEqual(["not_found", "ambiguous", "invalid"]);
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

  it("rejects non-applicable edits", () => {
    const notFound = checkResponse('{"edits":[{"input":"нет","replace":"x"}]}', "привет мир");
    expect(notFound.ok).toBe(false);
    if (!notFound.ok) expect(notFound.errors[0]).toContain("не найден");

    const ambiguous = checkResponse('{"edits":[{"input":"мир","replace":"x"}]}', "мир и мир");
    expect(ambiguous.ok).toBe(false);
    if (!ambiguous.ok) expect(ambiguous.errors[0]).toContain("несколько раз");

    const noop = checkResponse('{"edits":[{"input":"мир","replace":"мир"}]}', "привет мир");
    expect(noop.ok).toBe(false);
    if (!noop.ok) expect(noop.errors[0]).toContain("ничего не меняет");
  });
});

describe("runLlmCleanup", () => {
  it("returns edits on first valid response", async () => {
    let calls = 0;
    const result = await runLlmCleanup({
      text: "привет мир",
      promptText: "system",
      callModel: async () => {
        calls++;
        return { rawContent: '{"edits":[{"input":"мир","replace":"вселенная"}]}', model: "test-model" };
      },
      config: { maxRepairAttempts: 3 },
    });
    expect(calls).toBe(1);
    expect(result.status).toBe("ok");
    expect(result.edits).toEqual([{ input: "мир", replace: "вселенная" }]);
    expect(result.attempts).toBe(1);
    expect(result.repairUsed).toBe(false);
    expect(result.errorCode).toBeNull();
    expect(result.model).toBe("test-model");
  });

  it("sends validation errors back to the model and repairs", async () => {
    const captured: ChatMessage[][] = [];
    let calls = 0;
    const result = await runLlmCleanup({
      text: "привет мир",
      promptText: "system",
      callModel: async ({ messages }) => {
        calls++;
        captured.push(messages.map((message) => ({ ...message })));
        if (calls === 1) return { rawContent: '{"edits":[{"input":"нет","replace":"x"}]}' };
        return { rawContent: '{"edits":[{"input":"мир","replace":"вселенная"}]}' };
      },
      config: { maxRepairAttempts: 3 },
    });
    expect(calls).toBe(2);
    expect(result.status).toBe("ok");
    expect(result.attempts).toBe(2);
    expect(result.repairUsed).toBe(true);
    expect(captured[1]).toHaveLength(4);
    expect(captured[1][2].role).toBe("assistant");
    expect(captured[1][3].role).toBe("user");
    expect(captured[1][3].content).toContain("не найден");
  });

  it("reverts after three invalid responses", async () => {
    let calls = 0;
    const result = await runLlmCleanup({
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
    const result = await runLlmCleanup({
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
