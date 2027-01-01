import { createHash } from "node:crypto";
import type { TaskRecord } from "../model/types";

export type TaskEmbeddingTextInput = {
  projectName?: string | null;
  parentProjectName?: string | null;
  title: string;
  description?: string | null;
  assignee?: string | null;
};

function cleanPart(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/\s+/g, " ").trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function buildTaskEmbeddingText(input: TaskEmbeddingTextInput): string {
  const parts: string[] = [];

  const parentName = cleanPart(input.parentProjectName);
  const projectName = cleanPart(input.projectName);
  if (parentName && projectName) {
    parts.push(`Проект: ${parentName} / ${projectName}`);
  } else if (projectName) {
    parts.push(`Проект: ${projectName}`);
  } else if (parentName) {
    parts.push(`Проект: ${parentName}`);
  }

  const title = cleanPart(input.title);
  if (title) {
    parts.push(`Задача: ${title}`);
  }

  const description = cleanPart(input.description);
  if (description) {
    parts.push(`Описание: ${description}`);
  }

  const assignee = cleanPart(input.assignee);
  if (assignee) {
    parts.push(`Исполнитель: ${assignee}`);
  }

  return parts.join("\n");
}

export function computeTaskEmbeddingHash(text: string): string {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  return createHash("sha256").update(normalized, "utf8").digest("hex");
}

export function hasTaskEmbeddingInputChanged(
  before: Pick<TaskRecord, "projectId" | "title" | "description" | "assignee">,
  after: Pick<TaskRecord, "projectId" | "title" | "description" | "assignee">,
): boolean {
  return (
    before.projectId !== after.projectId ||
    before.title !== after.title ||
    before.description !== after.description ||
    before.assignee !== after.assignee
  );
}
