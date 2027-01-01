import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { getDb } from "./client";
import { assistants, prompts, users } from "./schema";
import type { AssistantTool } from "./schema";

export const ASSISTANT_TOOLS: AssistantTool[] = [
  { name: "task.create", description: "Создать одну или несколько задач" },
  { name: "reminder.create", description: "Добавить или заменить напоминание для существующей задачи" },
  { name: "task.update", description: "Изменить существующую задачу" },
  { name: "task.complete", description: "Отметить задачу выполненной" },
  { name: "task.cancel", description: "Отменить задачу" },
  { name: "task.delete", description: "Убрать задачу из активной видимости" },
  { name: "project.create", description: "Создать проект" },
  { name: "project.create_subproject", description: "Создать подпроект (уровень 2) внутри корневого проекта" },
  { name: "project.add_information", description: "Добавить заметку, решение, договорённость или материал" },
  { name: "project.update_information", description: "Обновить существующую запись проекта" },
  { name: "project.search", description: "Найти информацию в проекте" },
  { name: "project.archive", description: "Архивировать проект" },
  { name: "project.restore", description: "Восстановить проект" },
  { name: "file.attach", description: "Обработать вложение и предложить сохранение" },
  { name: "marketing.idea_input", description: "Передать собственную идею" },
  { name: "marketing.source_input", description: "Передать ссылку или материал" },
  { name: "marketing.generate", description: "Запустить генерацию после подтверждения" },
  { name: "marketing.revise", description: "Запросить исправление текста" },
  { name: "marketing.image_regenerate", description: "Запросить новое изображение" },
  { name: "clarification", description: "Ответить на уточняющий вопрос" },
  { name: "unknown", description: "Не удалось надёжно определить действие" },
];

const here = dirname(fileURLToPath(import.meta.url));
export const VOICE_VALIDATION_PROMPT_PATH = resolve(
  here,
  "../../../../../docs/Prompt/VoiceValidation.md",
);
export const ASSISTANT_ROUTER_PROMPT_PATH = resolve(
  here,
  "../../../../../docs/Prompt/AssistantRouter.md",
);
export const AGENT_HANDLERS_BASE_PROMPT_PATH = resolve(
  here,
  "../../../../../docs/Prompt/AgentHandlersBase.md",
);
export const AGENT_TASK_CREATE_PROMPT_PATH = resolve(
  here,
  "../../../../../docs/Prompt/AgentTaskCreate.md",
);

export const AGENT_REMINDER_CREATE_PROMPT_PATH = resolve(
  here,
  "../../../../../docs/Prompt/AgentReminderCreate.md",
);

export const AGENT_REMINDER_RULES_PROMPT_PATH = resolve(
  here,
  "../../../../../docs/Prompt/AgentReminderRules.md",
);

export function normalizePromptText(text: string): string {
  return text.replace(/\r\n/g, "\n").trim();
}

export function extractPromptFromMarkdown(markdown: string, sourceLabel = "markdown"): string {
  const match = markdown.match(/```text\r?\n([\s\S]*?)```/);
  if (!match) {
    throw new Error(`Не найден блок \`\`\`text в ${sourceLabel}`);
  }
  const text = normalizePromptText(match[1]);
  if (!text) {
    throw new Error(`Блок \`\`\`text в ${sourceLabel} пустой`);
  }
  return text;
}

export function loadVoiceValidationPrompt(
  filePath: string = VOICE_VALIDATION_PROMPT_PATH,
): string {
  const markdown = readFileSync(filePath, "utf-8");
  return extractPromptFromMarkdown(markdown, filePath);
}

export function loadAssistantRouterPrompt(
  filePath: string = ASSISTANT_ROUTER_PROMPT_PATH,
): string {
  const markdown = readFileSync(filePath, "utf-8");
  return extractPromptFromMarkdown(markdown, filePath);
}

export function loadAgentHandlersBasePrompt(
  filePath: string = AGENT_HANDLERS_BASE_PROMPT_PATH,
): string {
  const markdown = readFileSync(filePath, "utf-8");
  return extractPromptFromMarkdown(markdown, filePath);
}

export function loadAgentTaskCreatePrompt(
  filePath: string = AGENT_TASK_CREATE_PROMPT_PATH,
): string {
  const markdown = readFileSync(filePath, "utf-8");
  return extractPromptFromMarkdown(markdown, filePath);
}

export function loadAgentReminderCreatePrompt(
  filePath: string = AGENT_REMINDER_CREATE_PROMPT_PATH,
): string {
  const markdown = readFileSync(filePath, "utf-8");
  return extractPromptFromMarkdown(markdown, filePath);
}

export function loadAgentReminderRulesPrompt(
  filePath: string = AGENT_REMINDER_RULES_PROMPT_PATH,
): string {
  const markdown = readFileSync(filePath, "utf-8");
  return extractPromptFromMarkdown(markdown, filePath);
}

export function computePromptHash(normalizedText: string): string {
  return createHash("sha256").update(normalizedText, "utf8").digest("hex");
}

export function computeNextPromptVersion(currentVersion: string): string {
  const trimmed = currentVersion.trim();
  const parsed = /^\d+$/.test(trimmed) ? Number.parseInt(trimmed, 10) : 0;
  return String(parsed + 1);
}

export type PromptUpsertResult = {
  name: string;
  action: "created" | "unchanged" | "updated";
  previousVersion: string | null;
  version: string;
};

export async function upsertPromptWithAutoVersion(input: {
  name: string;
  text: string;
}): Promise<PromptUpsertResult> {
  const db = getDb();
  const nextText = normalizePromptText(input.text);
  const nextHash = computePromptHash(nextText);
  const [existing] = await db
    .select({
      id: prompts.id,
      contentHash: prompts.contentHash,
      fileVersion: prompts.fileVersion,
    })
    .from(prompts)
    .where(eq(prompts.name, input.name))
    .limit(1);

  if (!existing) {
    await db.insert(prompts).values({
      name: input.name,
      text: nextText,
      contentHash: nextHash,
      fileVersion: "1",
    });
    return {
      name: input.name,
      action: "created",
      previousVersion: null,
      version: "1",
    };
  }

  if (existing.contentHash === nextHash) {
    return {
      name: input.name,
      action: "unchanged",
      previousVersion: existing.fileVersion,
      version: existing.fileVersion,
    };
  }

  const nextVersion = computeNextPromptVersion(existing.fileVersion);
  await db
    .update(prompts)
    .set({
      text: nextText,
      contentHash: nextHash,
      fileVersion: nextVersion,
      updatedAt: new Date(),
    })
    .where(eq(prompts.id, existing.id));

  return {
    name: input.name,
    action: "updated",
    previousVersion: existing.fileVersion,
    version: nextVersion,
  };
}

export function formatPromptUpsertLog(result: PromptUpsertResult): string {
  if (result.action === "created") {
    return `${result.name}: created v${result.version}`;
  }
  if (result.action === "unchanged") {
    return `${result.name}: unchanged v${result.version}`;
  }
  return `${result.name}: updated v${result.previousVersion} -> v${result.version}`;
}

export async function seedDatabase(): Promise<void> {
  const db = getDb();

  const existingUsers = await db.select({ id: users.id }).from(users).limit(1);
  if (existingUsers.length === 0) {
    await db.insert(users).values({
      displayName: "Основной пользователь",
      balanceUsd: "0.985000",
    });
  }

  await db
    .insert(assistants)
    .values({
      key: "main",
      name: "AI-ассистент",
      promptVersion: "1",
      tools: ASSISTANT_TOOLS,
    })
    .onConflictDoNothing({ target: assistants.key });

  // Удаляем устаревшую заглушку (идемпотентно).
  await db.delete(prompts).where(eq(prompts.name, "assistant_main"));

  const managedPrompts = [
    { name: "voice_validation", text: loadVoiceValidationPrompt() },
    { name: "assistant_router", text: loadAssistantRouterPrompt() },
    { name: "agent_handlers_base", text: loadAgentHandlersBasePrompt() },
    { name: "agent_task_create", text: loadAgentTaskCreatePrompt() },
    { name: "agent_reminder_create", text: loadAgentReminderCreatePrompt() },
    { name: "agent_reminder_rules", text: loadAgentReminderRulesPrompt() },
  ];

  for (const prompt of managedPrompts) {
    const result = await upsertPromptWithAutoVersion(prompt);
    console.log(`[seed] ${formatPromptUpsertLog(result)}`);
  }
}
