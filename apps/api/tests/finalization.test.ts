import { describe, expect, it } from "vitest";
import { runValidationRun } from "@/features/assistant/voice-input/validation-run";
import { type LlmCallModel } from "@/features/assistant/voice-input/validation-run/llm-run/types";
import type { ValidationRunDeps } from "@/features/assistant/voice-input/validation-run/types";

const prompt = { text: "Ты редактор", fileVersion: "3" };

function depsWith(callModel: LlmCallModel, promptExists = true): ValidationRunDeps {
  return {
    prompts: {
      getByName: async () => (promptExists ? prompt : null),
    },
    callModel,
  };
}

describe("runValidationRun", () => {
  it("applies valid LLM edits", async () => {
    const result = await runValidationRun(
      "привет мир",
      depsWith(async () => ({
        rawContent: '{"edits":[{"input":"мир","replace":"вселенная"}]}',
        model: "deepseek-v4.1-flash-1017",
        usage: { costUsd: 0.0003, promptTokens: 120, completionTokens: 60, reasoningTokens: 12 },
      })),
    );
    expect(result.outcome).toBe("ok");
    expect(result.textBefore).toBe("привет мир");
    expect(result.textAfter).toBe("привет вселенная");
    expect(result.llmDiff).toEqual([{ input: "мир", replace: "вселенная" }]);
    expect(result.promptVersion).toBe("3");
    expect(result.stats.llm?.status).toBe("ok");
    expect(result.stats.llm?.applied).toBe(1);
    expect(result.stats.llm?.editsReturned).toBe(1);
    expect(result.stats.llm?.promptName).toBe("voice_validation");
    expect(result.stats.llm?.promptVersion).toBe("3");
    expect(result.stats.llm?.attemptedModels).toEqual(["deepseek-v4.1-flash-1017"]);
    expect(result.stats.llm?.fallbackUsed).toBe(false);
    expect(result.stats.llm?.usageByModel["deepseek-v4.1-flash-1017"]).toMatchObject({
      costUsd: 0.0003,
      requests: 1,
    });
    expect(result.steps.llmRun?.edits).toEqual([{ input: "мир", replace: "вселенная" }]);
    expect(result.steps.diffApply?.outcome).toBe("applied");
    expect(result.costs.validationRun).toMatchObject({
      providerId: "claudehub",
      modelId: "deepseek-v4.1-flash-1017",
      costUsd: 0.0003,
      promptTokens: 120,
      completionTokens: 60,
      reasoningTokens: 12,
      requests: 1,
    });
    expect(result.costs.validationRun.usageByModel?.["deepseek-v4.1-flash-1017"]).toMatchObject({
      costUsd: 0.0003,
      requests: 1,
    });
  });

  it("loads the validation prompt as the LLM system message", async () => {
    let requestedPromptName = "";
    let systemPrompt = "";
    await runValidationRun("привет мир", {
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
      "вот привет мир",
      depsWith(async () => {
        throw new Error("down");
      }),
    );
    expect(result.outcome).toBe("ok");
    expect(result.textAfter).toBe("привет мир");
    expect(result.llmDiff).toBeNull();
    expect(result.stats.llm?.status).toBe("reverted");
    expect(result.stats.llm?.errorCode).toBe("llm_unavailable");
  });

  it("falls back when LLM response is invalid", async () => {
    const result = await runValidationRun(
      "привет мир",
      depsWith(async () => ({ rawContent: "не json" })),
    );
    expect(result.outcome).toBe("ok");
    expect(result.textAfter).toBe("привет мир");
    expect(result.llmDiff).toBeNull();
    expect(result.stats.llm?.status).toBe("reverted");
    expect(result.stats.llm?.errorCode).toBe("llm_invalid_response");
  });

  it("rejects edits that exceed the transcript safety guard", async () => {
    const result = await runValidationRun(
      "привет мир",
      depsWith(async () => ({ rawContent: '{"edits":[{"input":"привет мир","replace":""}]}' })),
    );
    expect(result.outcome).toBe("ok");
    expect(result.textAfter).toBe("привет мир");
    expect(result.llmDiff).toBeNull();
    expect(result.stats.llm?.status).toBe("reverted");
    expect(result.stats.llm?.errorCode).toBe("llm_guard_rejected");
    expect(result.stats.llm?.errors[0]).toContain("текста");
  });

  it("throws prompt_not_configured when prompt is missing", async () => {
    let called = false;
    await expect(
      runValidationRun(
        "привет мир",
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
    expect(result.stats.llm).toBeUndefined();
    expect(called).toBe(false);
  });

  it("keeps valid sequential edits and retries when fewer than 70 percent apply", async () => {
    let calls = 0;
    const result = await runValidationRun(
      "привет мир",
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
    expect(result.textAfter).toBe("мир мир");
    expect(result.stats.llm?.status).toBe("partial");
    expect(result.stats.llm?.errorCode).toBe("llm_partial_edits");
    expect(result.stats.llm?.applied).toBe(1);
    expect(result.stats.llm?.editsReturned).toBe(1);
    expect(result.stats.llm?.errors.join(" ")).toContain("ambiguous");
  });
});
