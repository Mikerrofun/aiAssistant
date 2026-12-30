import type { AssistantContextEntry } from "@/entities/assistant-context/model/types";
import {
  buildProjectRoutingTree,
  type ActiveProjectForRouting,
  type ProjectLifecycle,
} from "@/entities/project/model/types";

const LIFECYCLE_LABELS_RU: Record<ProjectLifecycle, string> = {
  PERMANENT: "постоянный",
  TEMPORARY: "временный",
  PLANNED: "плановый",
  SUPPORTING: "поддерживающий",
  EXPLORATORY: "условный",
};

export function formatProjectLifecycleRu(lifecycle: ProjectLifecycle): string {
  return LIFECYCLE_LABELS_RU[lifecycle];
}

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

  const tree = buildProjectRoutingTree(projects);
  const blocks: string[] = [];

  for (const { root, subprojects } of tree) {
    const rootLines: string[] = [
      `- id: ${root.id} | name: ${root.name} | priority: ${root.priority} (${formatProjectLifecycleRu(root.lifecycle)})`,
    ];

    if (root.roleSummary?.trim()) {
      rootLines.push(`  role: ${root.roleSummary.trim()}`);
    }
    if (root.rules?.trim()) {
      rootLines.push(`  rules: ${root.rules.trim()}`);
    }
    const profileDetails = root.profile?.trim() || root.description?.trim() || "без описания";
    rootLines.push(`  profile: ${profileDetails}`);

    if (subprojects.length > 0) {
      rootLines.push("  Подпроекты:");
      for (const sub of subprojects) {
        const subDetails = sub.profile?.trim() || sub.description?.trim();
        const parts = [`id: ${sub.id}`, `name: ${sub.name}`];
        if (subDetails) {
          parts.push(`profile: ${subDetails}`);
        }
        rootLines.push(`    - ${parts.join(" | ")}`);
        if (sub.roleSummary?.trim()) {
          rootLines.push(`      role: ${sub.roleSummary.trim()}`);
        }
        if (sub.rules?.trim()) {
          rootLines.push(`      rules: ${sub.rules.trim()}`);
        }
      }
    }

    blocks.push(rootLines.join("\n"));
  }

  return `Активные проекты (2 уровня: корневые проекты и их подпроекты):\n${blocks.join("\n")}`;
}
