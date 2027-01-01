import { describe, expect, it } from "vitest";
import {
  computeNextPromptVersion,
  extractPromptFromMarkdown,
  formatPromptUpsertLog,
  loadAgentHandlersBasePrompt,
  loadAgentReminderCreatePrompt,
  loadAgentReminderRulesPrompt,
  loadAgentTaskCreatePrompt,
  loadAssistantRouterPrompt,
  loadVoiceValidationPrompt,
  normalizePromptText,
} from "@/shared/db/seed";

describe("prompt seed helpers", () => {
  it("extracts and normalizes text fence from markdown", () => {
    const md = "# Title\r\n\r\n```text\r\nПервая строка\r\nВторая строка\r\n```\r\n\r\nFooter";
    expect(extractPromptFromMarkdown(md)).toBe("Первая строка\nВторая строка");
  });

  it("throws when markdown has no text fence or empty fence", () => {
    expect(() => extractPromptFromMarkdown("# No block", "test.md")).toThrow("test.md");
    expect(() => extractPromptFromMarkdown("```text\n   \n```", "empty.md")).toThrow("empty.md");
  });

  it("increments numeric prompt versions and falls back to 1 for non-numeric values", () => {
    expect(computeNextPromptVersion("1")).toBe("2");
    expect(computeNextPromptVersion("2")).toBe("3");
    expect(computeNextPromptVersion("10")).toBe("11");
    expect(computeNextPromptVersion("")).toBe("1");
    expect(computeNextPromptVersion("v1")).toBe("1");
  });

  it("normalizes CRLF line endings identically", () => {
    expect(normalizePromptText("a\r\nb\r\n")).toBe(normalizePromptText("a\nb"));
  });

  it("loads VoiceValidation.md prompt as the single source of truth", () => {
    const prompt = loadVoiceValidationPrompt();
    expect(prompt).toContain("Strict Fix / Hard Stop");
    expect(prompt).toContain("Обязательный чеклист прохода");
    expect(prompt).toContain('"edits"');
  });

  it("loads AssistantRouter.md, AgentHandlersBase.md, and AgentTaskCreate.md prompts", () => {
    const routerPrompt = loadAssistantRouterPrompt();
    expect(routerPrompt).toContain('"task.create"');
    expect(routerPrompt).toContain('"reminder.create"');
    expect(routerPrompt).toContain('"projectCandidates"');

    const basePrompt = loadAgentHandlersBasePrompt();
    expect(basePrompt).toContain("примерно в 3");
    expect(basePrompt).toContain("15:00");

    const taskCreatePrompt = loadAgentTaskCreatePrompt();
    expect(taskCreatePrompt).toContain('"dueDate"');
    expect(taskCreatePrompt).toContain('"dueTime"');
    expect(taskCreatePrompt).not.toContain('"reminder"');

    const reminderCreatePrompt = loadAgentReminderCreatePrompt();
    expect(reminderCreatePrompt).toContain('"taskId"');
    expect(reminderCreatePrompt).toContain('"candidateTaskIds"');
  });

  it("keeps reminder rules only in AgentReminderRules.md", () => {
    const reminderPrompt = loadAgentReminderRulesPrompt();
    expect(reminderPrompt).toContain('"reminder"');
    expect(reminderPrompt).toContain("day_before");
    expect(reminderPrompt).toContain("on_due_date");
    expect(reminderPrompt).toContain("НИКОГДА не требует уточнения");
  });

  it("formats seed logs for created, unchanged and updated actions", () => {
    expect(
      formatPromptUpsertLog({
        name: "voice_validation",
        action: "created",
        previousVersion: null,
        version: "1",
      }),
    ).toBe("voice_validation: created v1");
    expect(
      formatPromptUpsertLog({
        name: "voice_validation",
        action: "unchanged",
        previousVersion: "2",
        version: "2",
      }),
    ).toBe("voice_validation: unchanged v2");
    expect(
      formatPromptUpsertLog({
        name: "voice_validation",
        action: "updated",
        previousVersion: "2",
        version: "3",
      }),
    ).toBe("voice_validation: updated v2 -> v3");
  });
});
