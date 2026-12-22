"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Folder } from "lucide-react";
import { useAuditStore } from "@/entities/audit/model/store";
import { useProjectStore } from "@/entities/project/model/store";
import { useTaskStore } from "@/entities/task/model/store";
import { AddEntrySheet } from "@/features/project-entries/ui/add-entry-sheet";
import { getTodayKey, timeToMinutes } from "@/shared/lib/date";
import { buttonStyles } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { PageHeading } from "@/shared/ui/page-heading";
import { ProjectMaterialsSection } from "./project-materials-section";
import { ProjectMenuSheet } from "./project-menu-sheet";
import { ProjectOverview } from "./project-overview";
import { ProjectTasksSection } from "./project-tasks-section";

export function ProjectDetailPage({ projectId }: { projectId: string }) {
  const router = useRouter();
  const project = useProjectStore((state) =>
    state.projects.find((item) => item.id === projectId),
  );
  const entries = useProjectStore((state) => state.entries);
  const setArchived = useProjectStore((state) => state.setArchived);
  const tasks = useTaskStore((state) => state.tasks);
  const toggleTask = useTaskStore((state) => state.toggleTask);
  const logAudit = useAuditStore((state) => state.log);

  const [entrySheetOpen, setEntrySheetOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const todayKey = getTodayKey();

  const projectTasks = useMemo(
    () => (project ? tasks.filter((task) => task.projectId === project.id) : []),
    [tasks, project],
  );

  const activeTasks = useMemo(
    () =>
      projectTasks
        .filter((task) => task.status === "IN_PROGRESS")
        .sort((a, b) => {
          if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
          return timeToMinutes(a.dueTime) - timeToMinutes(b.dueTime);
        }),
    [projectTasks],
  );

  const closedTasks = useMemo(
    () =>
      projectTasks
        .filter((task) => task.status !== "IN_PROGRESS")
        .sort((a, b) => (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt)),
    [projectTasks],
  );

  const projectEntries = useMemo(
    () =>
      project
        ? entries
            .filter((entry) => entry.projectId === project.id)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        : [],
    [entries, project],
  );

  if (!project) {
    return (
      <div className="space-y-5 pb-6 pt-5">
        <PageHeading title="Проект не найден" />
        <EmptyState
          icon={<Folder />}
          title="Не удалось открыть проект"
          description="Возможно, ссылка устарела или проект был перемещён."
          action={
            <Link href="/projects" className={buttonStyles({ size: "sm" })}>
              К проектам
            </Link>
          }
        />
      </div>
    );
  }

  const handleToggle = (taskId: string) => {
    const task = projectTasks.find((item) => item.id === taskId);
    if (!task) return;
    const wasCompleted = task.status === "COMPLETED";
    toggleTask(taskId);
    logAudit({
      category: "TASK",
      title: wasCompleted ? "Задача возвращена в работу" : "Задача отмечена выполненной",
      detail: `«${task.title}»`,
    });
  };

  const handleToggleArchive = () => {
    const nextArchived = !project.archived;
    setArchived(project.id, nextArchived);
    logAudit({
      category: "PROJECT",
      title: nextArchived ? "Проект перенесён в архив" : "Проект восстановлен из архива",
      detail: `«${project.name}»`,
    });
    setMenuOpen(false);
    if (nextArchived) {
      router.push("/projects");
    }
  };

  return (
    <div className="space-y-6 pb-6 pt-5">
      <ProjectOverview
        project={project}
        activeTasksCount={activeTasks.length}
        onOpenMenu={() => setMenuOpen(true)}
      />

      <ProjectTasksSection
        key={project.id}
        activeTasks={activeTasks}
        closedTasks={closedTasks}
        todayKey={todayKey}
        onToggle={handleToggle}
      />

      <ProjectMaterialsSection
        entries={projectEntries}
        archived={project.archived}
        onAdd={() => setEntrySheetOpen(true)}
      />

      {!project.archived ? (
        <AddEntrySheet
          open={entrySheetOpen}
          onClose={() => setEntrySheetOpen(false)}
          projectId={project.id}
          projectName={project.name}
        />
      ) : null}

      <ProjectMenuSheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        project={project}
        onToggleArchive={handleToggleArchive}
      />
    </div>
  );
}
