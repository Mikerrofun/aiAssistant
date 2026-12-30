"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Folder, FolderTree, Loader2, Plus } from "lucide-react";
import { useAuditStore } from "@/entities/audit/model/store";
import { fetchProjectDetailApi } from "@/entities/project/api/projects-api";
import { useProjectStore } from "@/entities/project/model/store";
import { sortProjectsByPriority, type Project } from "@/entities/project/model/types";
import { ProjectCard } from "@/entities/project/ui/project-card";
import { useTaskStore } from "@/entities/task/model/store";
import { AddEntrySheet } from "@/features/project-entries/ui/add-entry-sheet";
import { getTodayKey, timeToMinutes } from "@/shared/lib/date";
import { revealDelay } from "@/shared/lib/motion";
import { buttonStyles } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { PageHeading } from "@/shared/ui/page-heading";
import { SectionHeader } from "@/shared/ui/section-header";
import { ProjectMaterialsSection } from "./project-materials-section";
import { ProjectMenuSheet } from "./project-menu-sheet";
import { ProjectOverview } from "./project-overview";
import { ProjectTasksSection } from "./project-tasks-section";

export function ProjectDetailPage({ projectId }: { projectId: string }) {
  const router = useRouter();
  const projects = useProjectStore((state) => state.projects);
  const entries = useProjectStore((state) => state.entries);
  const setArchived = useProjectStore((state) => state.setArchived);
  const confirmAgreement = useProjectStore((state) => state.confirmAgreement);
  const supersedeEntry = useProjectStore((state) => state.supersedeEntry);
  const tasks = useTaskStore((state) => state.tasks);
  const mergeProjectTasks = useTaskStore((state) => state.mergeProjectTasks);
  const toggleTask = useTaskStore((state) => state.toggleTask);
  const logAudit = useAuditStore((state) => state.log);

  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [parent, setParent] = useState<Project | null>(null);
  const [subprojects, setSubprojects] = useState<Project[]>([]);
  const [entrySheetOpen, setEntrySheetOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const project = useMemo(
    () => projects.find((item) => item.id === projectId),
    [projects, projectId],
  );

  const loadDetail = useCallback(async () => {
    setLoading(true);
    try {
      const detail = await fetchProjectDetailApi(projectId, { includeArchivedNotes: true });
      setParent(detail.parent);
      setSubprojects(sortProjectsByPriority(detail.subprojects));
      mergeProjectTasks(projectId, detail.tasks);
      useProjectStore.setState((state) => {
        const incoming = [detail.project, ...detail.subprojects, ...(detail.parent ? [detail.parent] : [])];
        const byId = new Map(state.projects.map((p) => [p.id, p]));
        for (const item of incoming) {
          byId.set(item.id, { ...byId.get(item.id), ...item });
        }
        return {
          projects: Array.from(byId.values()),
          entries: [
            ...state.entries.filter((entry) => entry.projectId !== projectId),
            ...detail.notes,
          ],
        };
      });
      setNotFound(false);
    } catch {
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  }, [projectId, mergeProjectTasks]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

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
          const leftPriority = a.priority === "URGENT" ? 0 : 1;
          const rightPriority = b.priority === "URGENT" ? 0 : 1;
          if (leftPriority !== rightPriority) return leftPriority - rightPriority;
          const leftDate = a.dueDate ?? "9999-99-99";
          const rightDate = b.dueDate ?? "9999-99-99";
          if (leftDate !== rightDate) return leftDate < rightDate ? -1 : 1;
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

  if (loading && !project) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-[14px] text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Загружаем проект…
      </div>
    );
  }

  if (!project || notFound) {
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

  const isRootProject = project.parentId === null;
  const activeSubprojects = subprojects.filter((sub) => !sub.archived);

  const handleToggle = async (taskId: string) => {
    const task = projectTasks.find((item) => item.id === taskId);
    if (!task) return;
    const wasCompleted = task.status === "COMPLETED";
    await toggleTask(taskId);
    logAudit({
      category: "TASK",
      title: wasCompleted ? "Задача возвращена в работу" : "Задача отмечена выполненной",
      detail: `«${task.title}»`,
    });
  };

  const handleToggleArchive = async () => {
    const nextArchived = !project.archived;
    await setArchived(project.id, nextArchived);
    logAudit({
      category: "PROJECT",
      title: nextArchived ? "Проект перенесён в архив" : "Проект восстановлен из архива",
      detail: `«${project.name}»`,
    });
    setMenuOpen(false);
    if (nextArchived) {
      router.push(parent ? `/projects/${parent.id}` : "/projects");
    }
  };

  const handleConfirmAgreement = async (noteId: string) => {
    const updated = await confirmAgreement(noteId);
    logAudit({
      category: "PROJECT",
      title: "Договорённость подтверждена",
      detail: `«${project.name}» · ${updated.title}`,
    });
  };

  const handleSupersede = async (noteId: string, input: { title: string; body: string }) => {
    const result = await supersedeEntry(noteId, input);
    logAudit({
      category: "PROJECT",
      title: "Запись обновлена новой версией",
      detail: `«${project.name}» · ${result.newNote.title}`,
    });
  };

  return (
    <div className="space-y-6 pb-6 pt-5">
      <ProjectOverview
        project={project}
        parent={parent}
        activeTasksCount={activeTasks.length}
        onOpenMenu={() => setMenuOpen(true)}
      />

      {isRootProject ? (
        <section aria-labelledby="project-subprojects-heading" className="space-y-3">
          <SectionHeader
            id="project-subprojects-heading"
            title="Подпроекты"
            subtitle="Клиентские проекты и самостоятельные инициативы внутри направления"
            action={
              !project.archived ? (
                <Link
                  href={`/projects/new?parentId=${project.id}`}
                  className={buttonStyles({ variant: "primary-soft", size: "sm" })}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  Подпроект
                </Link>
              ) : undefined
            }
          />

          {activeSubprojects.length === 0 ? (
            <EmptyState
              icon={<FolderTree />}
              title="Подпроектов пока нет"
              description="Создайте подпроект, если внутри направления появился отдельный клиент или крупная инициатива (например, ЭДАС или Премия «ПЕРВЫЙ»)."
            />
          ) : (
            <div className="space-y-2">
              {activeSubprojects.map((sub, index) => (
                <ProjectCard
                  key={sub.id}
                  project={sub}
                  activeTasksCount={sub.activeTasksCount}
                  style={revealDelay(index)}
                />
              ))}
            </div>
          )}
        </section>
      ) : null}

      <ProjectTasksSection
        key={project.id}
        activeTasks={activeTasks}
        closedTasks={closedTasks}
        todayKey={todayKey}
        onToggle={(id) => void handleToggle(id)}
      />

      <ProjectMaterialsSection
        entries={projectEntries}
        archived={project.archived}
        onAdd={() => setEntrySheetOpen(true)}
        onConfirmAgreement={handleConfirmAgreement}
        onSupersede={handleSupersede}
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
        onToggleArchive={() => void handleToggleArchive()}
      />
    </div>
  );
}
