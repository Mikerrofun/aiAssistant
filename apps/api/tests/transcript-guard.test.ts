import { describe, expect, it } from "vitest";
import { checkTranscriptGuard } from "@/features/assistant/voice-input/validation-run/llm-run";
import { applyReplaceEdits } from "@/features/assistant/voice-input/validation-run/llm-run/lib/apply-edits";

describe("checkTranscriptGuard", () => {
  it("rejects changes that remove over 30 percent of the text", () => {
    const result = checkTranscriptGuard("x".repeat(100), "x".repeat(69));

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toContain("31.0%");
  });

  it("protects unique numeric facts", () => {
    const result = checkTranscriptGuard("заказ 100, сумма 250", "заказ 100");

    expect(result.ok).toBe(false);
    expect(result.missingNumbers).toEqual(["250"]);
  });

  it("allows small changes and keeps valid edits when other edits do not match", () => {
    const result = applyReplaceEdits("привет мир", [
      { input: "привет", replace: "здравствуйте" },
      { input: "нет в тексте", replace: "исправлено" },
    ]);
    const guard = checkTranscriptGuard("привет мир", result.text);

    expect(result.applied).toBe(1);
    expect(result.skipped).toHaveLength(1);
    expect(guard.ok).toBe(true);
  });
});
