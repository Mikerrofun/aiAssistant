import { describe, expect, it } from "vitest";
import { runValidationRun } from "@/features/assistant/voice-input/validation-run";
import { type LlmCallModel } from "@/features/assistant/voice-input/validation-run/llm-run/types";
import type { ValidationRunDeps } from "@/features/assistant/voice-input/validation-run/types";

const prompt = { text: "Ты редактор", fileVersion: "3" };
const longText =
  "привет мир это достаточно длинный текст чтобы пройти порог в сто символов и запустить этап языковой модели";

function depsWith(callModel: LlmCallModel, promptExists = true): ValidationRunDeps {
  return {
    prompts: {
      getByName: async () => (promptExists ? prompt : null),
    },
    callModel,
  };
}

describe("runValidationRun", () => {
  it("skips LLM when skipLlmForShortCleanText is enabled and text length is <= 100 chars", async () => {
    let called = false;
    const result = await runValidationRun(
      "привет мир",
      depsWith(async () => {
        called = true;
        return { rawContent: '{"edits":[]}' };
      }),
      { skipLlmForShortCleanText: true },
    );

    expect(called).toBe(false);
    expect(result.outcome).toBe("ok");
    expect(result.textAfter).toBe("привет мир");
    expect(result.llmDiff).toBeNull();
    expect(result.promptVersion).toBeNull();
    expect(result.costs).toEqual({});
    expect(result.steps.llmRun).toBeNull();
  });

  it("still runs LLM on short text when skipLlmForShortCleanText is disabled (voice path)", async () => {
    let called = false;
    const result = await runValidationRun(
      "завтракать в 3",
      depsWith(async () => {
        called = true;
        return { rawContent: '{"edits":[{"input":"завтракать","replace":"завтра"}]}' };
      }),
      { skipLlmForShortCleanText: false },
    );

    expect(called).toBe(true);
    expect(result.textAfter).toBe("завтра в 3");
  });

  it("applies valid LLM edits for texts over 100 chars", async () => {
    const result = await runValidationRun(
      longText,
      depsWith(async () => ({
        rawContent: '{"edits":[{"input":"мир","replace":"вселенная"}]}',
        model: "deepseek/deepseek-v4.1-flash-1017",
        usage: { costUsd: 0.0003, promptTokens: 120, completionTokens: 60, reasoningTokens: 12 },
      })),
    );
    expect(result.outcome).toBe("ok");
    expect(result.textBefore).toBe(longText);
    expect(result.textAfter).toBe(longText.replace("мир", "вселенная"));
    expect(result.llmDiff).toEqual([{ input: "мир", replace: "вселенная" }]);
    expect(result.promptVersion).toBe("3");
    expect(result.pipelineStats).toEqual({});
    expect(result.costs.validationRun).toBe(0.0003);
    expect(result.steps.llmRun?.edits).toEqual([{ input: "мир", replace: "вселенная" }]);
    expect(result.steps.diffApply?.outcome).toBe("applied");
  });

  it("loads the validation prompt as the LLM system message", async () => {
    let requestedPromptName = "";
    let systemPrompt = "";
    await runValidationRun(longText, {
      prompts: {
        getByName: async (name) => {
          requestedPromptName = name;
          return prompt;
        },
      },
      callModel: async ({ messages }) => {
        systemPrompt = messages[0]?.content ?? "";
        return { rawContent: '{"edits":[]}' };
      },
    });

    expect(requestedPromptName).toBe("voice_validation");
    expect(systemPrompt).toBe(prompt.text);
  });

  it("falls back to autofix text when LLM is unavailable", async () => {
    const result = await runValidationRun(
      `вот ${longText}`,
      depsWith(async () => {
        throw new Error("down");
      }),
    );
    expect(result.outcome).toBe("ok");
    expect(result.textAfter).toBe(longText);
    expect(result.llmDiff).toBeNull();
    expect(result.pipelineStats.validationRun).toContain("llm_unavailable");
  });

  it("falls back when LLM response is invalid", async () => {
    const result = await runValidationRun(
      longText,
      depsWith(async () => ({ rawContent: "не json" })),
    );
    expect(result.outcome).toBe("ok");
    expect(result.textAfter).toBe(longText);
    expect(result.llmDiff).toBeNull();
    expect(result.pipelineStats.validationRun).toContain("llm_invalid_response");
  });

  it("rejects edits that exceed the transcript safety guard", async () => {
    const result = await runValidationRun(
      longText,
      depsWith(async () => ({
        rawContent: JSON.stringify({ edits: [{ input: longText, replace: "" }] }),
      })),
    );
    expect(result.outcome).toBe("ok");
    expect(result.textAfter).toBe(longText);
    expect(result.llmDiff).toBeNull();
    expect(result.pipelineStats.validationRun).toContain("llm_guard_rejected");
    expect(result.pipelineStats.validationRun?.join(" ")).toContain("текста");
  });

  it("throws prompt_not_configured when prompt is missing", async () => {
    let called = false;
    await expect(
      runValidationRun(
        longText,
        depsWith(async () => {
          called = true;
          return { rawContent: '{"edits":[]}' };
        }, false),
      ),
    ).rejects.toMatchObject({ pipelineCode: "prompt_not_configured" });
    expect(called).toBe(false);
  });

  it("returns empty_text without calling LLM when V16 remains", async () => {
    let called = false;
    const result = await runValidationRun(
      "...",
      depsWith(async () => {
        called = true;
        return { rawContent: '{"edits":[]}' };
      }),
    );
    expect(result.outcome).toBe("empty_text");
    expect(result.textAfter).toBe("");
    expect(result.promptVersion).toBeNull();
    expect(result.llmDiff).toBeNull();
    expect(result.pipelineStats).toEqual({});
    expect(called).toBe(false);
  });

  it("keeps valid sequential edits and retries when fewer than 70 percent apply", async () => {
    let calls = 0;
    const result = await runValidationRun(
      longText,
      depsWith(async () => {
        calls++;
        return calls === 1
          ? {
              rawContent:
                '{"edits":[{"input":"привет","replace":"мир"},{"input":"мир","replace":"x"}]}',
            }
          : { rawContent: '{"edits":[]}' };
      }),
    );

    expect(calls).toBe(2);
    expect(result.textAfter).toBe(longText.replace("привет", "мир"));
    expect(result.pipelineStats.validationRun).toContain("llm_partial_edits");
    expect(result.pipelineStats.validationRun?.join(" ")).toContain("ambiguous");
  });
});
