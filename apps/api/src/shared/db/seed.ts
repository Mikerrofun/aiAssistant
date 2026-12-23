import { getDb } from "./client";
import { assistants, prompts } from "./schema";
import type { AssistantTool } from "./schema";

export const ASSISTANT_TOOLS: AssistantTool[] = [
  { name: "task.create", description: "Создать одну или несколько задач" },
  { name: "task.update", description: "Изменить существующую задачу" },
  { name: "task.complete", description: "Отметить задачу выполненной" },
  { name: "task.cancel", description: "Отменить задачу" },
  { name: "task.delete", description: "Убрать задачу из активной видимости" },
  { name: "project.create", description: "Создать проект" },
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



export const ASSISTANT_MAIN_PROMPT = `Ты — основной AI-ассистент Mini App. Определи намерение пользователя и верни структурированный результат по схеме. В этом срезе промпт не вызывается.`;

export async function seedDatabase(): Promise<void> {
  const db = getDb();

  await db
    .insert(assistants)
    .values({
      key: "main",
      name: "AI-ассистент",
      promptVersion: "1",
      tools: ASSISTANT_TOOLS,
    })
    .onConflictDoNothing({ target: assistants.key });

  await db
    .insert(prompts)
    .values([
      { name: "assistant_main", text: ASSISTANT_MAIN_PROMPT, fileVersion: "1" },
    ])
    .onConflictDoNothing({ target: prompts.name });
}
