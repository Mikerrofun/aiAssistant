"use client";

import { useState } from "react";
import Link from "next/link";
import { FolderPlus, Plus, Search } from "lucide-react";
import { useProjectStore } from "@/entities/project/model/store";
import { ProjectCard } from "@/entities/project/ui/project-card";
import { useTaskStore } from "@/entities/task/model/store";
import { useAuditStore } from "@/entities/audit/model/store";
import { revealDelay } from "@/shared/lib/motion";
import { buttonStyles } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { Input } from "@/shared/ui/field";
import { PageHeading } from "@/shared/ui/page-heading";
import { SegmentedTabs } from "@/shared/ui/segmented-tabs";

export function ProjectsPage() {
  const projects = useProjectStore((state) => state.projects);
  const setArchived = useProjectStore((state) => state.setArchived);
  const tasks = useTaskStore((state) => state.tasks);
  const logAudit = useAuditStore((state) => state.log);

  const [tab, setTab] = useState<"active" | "archive">("active");
  const [query, setQuery] = useState("");

  const activeProjects = projects.filter((project) => !project.archived);
  const archivedProjects = projects.filter((project) => project.archived);

  const normalizedQuery = query.trim().toLowerCase();
  const visibleProjects = (tab === "active" ? activeProjects : archivedProjects).filter(
    (project) =>
      !normalizedQuery ||
      project.name.toLowerCase().includes(normalizedQuery) ||
      project.description.toLowerCase().includes(normalizedQuery),
  );

  const activeCountByProject = (projectId: string) =>
    tasks.filter((task) => task.projectId === projectId && task.status === "IN_PROGRESS").length;

  const handleRestore = (projectId: string, projectName: string) => {
    setArchived(projectId, false);
    logAudit({
      category: "PROJECT",
      title: "Проект восстановлен из архива",
      detail: `«${projectName}»`,
    });
  };

  return (
    <div className="space-y-5 pb-6 pt-5">
      <PageHeading
        title="Проекты"
        description="Задачи сгруппированы по проектам"
        action={
          <Link
            href="/projects/new"
            aria-label="Создать проект"
            className={buttonStyles({
              variant: "primary-soft",
              size: "icon",
              className: "size-11 rounded-2xl",
            })}
          >
            <Plus className="size-5" aria-hidden="true" />
          </Link>
        }
      />

      <Input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Поиск по проектам"
        aria-label="Поиск по проектам"
        leadingIcon={<Search />}
      />

      <SegmentedTabs
        ariaLabel="Список проектов"
        items={[
          { value: "active", label: "Активные", count: activeProjects.length },
          { value: "archive", label: "Архив", count: archivedProjects.length },
        ]}
        value={tab}
        onChange={(value) => setTab(value as "active" | "archive")}
      />

      {visibleProjects.length === 0 ? (
        <EmptyState
          icon={<FolderPlus />}
          title={normalizedQuery ? "Ничего не найдено" : tab === "archive" ? "Архив пуст" : "Проектов пока нет"}
          description={
            normalizedQuery
              ? "Попробуйте изменить запрос или выбрать другой раздел."
              : tab === "archive"
                ? "Архивированные проекты будут появляться здесь и сохранят все задачи и материалы."
                : "Создайте первый проект, чтобы группировать задачи, заметки и материалы."
          }
          action={
            !normalizedQuery && tab === "active" ? (
              <Link href="/projects/new" className={buttonStyles({ size: "sm" })}>
                <Plus className="size-4" aria-hidden="true" />
                Создать проект
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div key={tab} className="animate-fade-in space-y-2.5">
          {visibleProjects.map((project, index) => (
            <ProjectCard
              key={project.id}
              project={project}
              activeTasksCount={activeCountByProject(project.id)}
              onRestore={
                project.archived
                  ? () => handleRestore(project.id, project.name)
                  : undefined
              }
              style={revealDelay(index)}
            />
          ))}
        </div>
      )}

      <Link
        href="/projects/new"
        className={buttonStyles({ variant: "primary-soft", size: "lg", className: "w-full" })}
      >
        <Plus className="size-5" aria-hidden="true" />
        Создать проект
      </Link>
    </div>
  );
}
