"use client";

import { useMemo } from "react";
import { useProjectStore } from "@/entities/project/model/store";
import type { Project } from "@/entities/project/model/types";
import { useSettingsStore } from "@/entities/settings/model/store";
import { useTaskStore } from "@/entities/task/model/store";
import { DictationCta } from "@/features/voice-recording";
import { formatDateUpper, getTodayKey, pluralizeRu, timeToMinutes } from "@/shared/lib/date";
import { PageHeading } from "@/shared/ui/page-heading";
import { TodayTasksSection } from "./today-tasks-section";
import { TopProjectsSection } from "./top-projects-section";

export function HomePage() {
  const projects = useProjectStore((state) => state.projects);
  const tasks = useTaskStore((state) => state.tasks);
  const toggleTask = useTaskStore((state) => state.toggleTask);
  const userName = useSettingsStore((state) => state.userName);

  const todayKey = getTodayKey();

  const projectById = useMemo(
    () => new Map<string, Project>(projects.map((project) => [project.id, project])),
    [projects],
  );

  const activeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const task of tasks) {
      if (task.status !== "IN_PROGRESS" || !task.projectId) continue;
      counts.set(task.projectId, (counts.get(task.projectId) ?? 0) + 1);
    }
    return counts;
  }, [tasks]);

  const todaysTasks = useMemo(
    () =>
      tasks
        .filter(
          (task) =>
            task.dueDate === todayKey && task.status !== "CANCELLED" && task.projectId !== null,
        )
        .sort((a, b) => {
          const aDone = a.status === "COMPLETED" ? 1 : 0;
          const bDone = b.status === "COMPLETED" ? 1 : 0;
          if (aDone !== bDone) return aDone - bDone;
          return timeToMinutes(a.dueTime) - timeToMinutes(b.dueTime);
        }),
    [tasks, todayKey],
  );

  const plannedCount = todaysTasks.filter((task) => task.status === "IN_PROGRESS").length;
  const plannedLabel =
    plannedCount === 0
      ? "На сегодня задач нет"
      : `На сегодня запланировано ${plannedCount} ${pluralizeRu(plannedCount, ["задача", "задачи", "задач"])}`;

  const topProjects = useMemo(
    () =>
      projects
        .filter((project) => !project.archived)
        .slice()
        .sort(
          (a, b) => (activeCounts.get(b.id) ?? 0) - (activeCounts.get(a.id) ?? 0),
        )
        .slice(0, 3),
    [projects, activeCounts],
  );

  return (
    <div className="space-y-6 pb-6 pt-5">
      <PageHeading
        eyebrow={formatDateUpper(todayKey)}
        title={userName ? `Привет, ${userName}` : "Привет"}
        description={plannedLabel}
      />

      <DictationCta />

      <TodayTasksSection
        tasks={todaysTasks}
        projectById={projectById}
        todayKey={todayKey}
        onToggle={toggleTask}
      />

      <TopProjectsSection projects={topProjects} activeCounts={activeCounts} />
    </div>
  );
}
