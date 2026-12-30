import type { AssistantContextEntry } from "@/entities/assistant-context/model/types";
import type { ActiveProjectForRouting } from "@/entities/project/model/types";

export function formatRecentContextForPrompt(entries: readonly AssistantContextEntry[]): string {
  if (entries.length === 0) return "";
  const lines = entries.map((entry) => {
    const speaker = entry.role === "ASSISTANT" ? "Ассистент" : "Пользователь";
    return `- [${speaker}]: ${entry.text}`;
  });
  return `Недавний контекст диалога:\n${lines.join("\n")}`;
}

export function formatProjectsForPrompt(projects: readonly ActiveProjectForRouting[]): string {
  if (projects.length === 0) {
    return "Активные проекты: список пуст.";
  }

  const lines = projects.map((project) => {
    const details = project.profile?.trim() || project.description?.trim() || "без описания";
    return `- id: ${project.id}\n  name: ${project.name}\n  profile: ${details}`;
  });

  return `Активные проекты:\n${lines.join("\n")}`;
}
