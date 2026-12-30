"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { FolderPlus, Loader2, Plus, Search } from "lucide-react";
import { useAuditStore } from "@/entities/audit/model/store";
import { useProjectStore } from "@/entities/project/model/store";
import { sortProjectsByPriority } from "@/entities/project/model/types";
import { ProjectCard } from "@/entities/project/ui/project-card";
import { revealDelay } from "@/shared/lib/motion";
import { buttonStyles } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { Input } from "@/shared/ui/field";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";
import { SegmentedTabs } from "@/shared/ui/segmented-tabs";

export function ProjectsPage() {
  const projects = useProjectStore((state) => state.projects);
  const loading = useProjectStore((state) => state.loading);
  const loaded = useProjectStore((state) => state.loaded);
  const error = useProjectStore((state) => state.error);
  const syncProjects = useProjectStore((state) => state.syncProjects);
  const setArchived = useProjectStore((state) => state.setArchived);
  const logAudit = useAuditStore((state) => state.log);

  const [tab, setTab] = useState<"active" | "archive">("active");
  const [query, setQuery] = useState("");

  useEffect(() => {
    void syncProjects();
  }, [syncProjects]);

  const { activeProjects, archivedProjects } = useMemo(() => {
    const roots = sortProjectsByPriority(projects.filter((project) => project.parentId === null));
    return {
      activeProjects: roots.filter((project) => !project.archived),
      archivedProjects: roots.filter((project) => project.archived),
    };
  }, [projects]);

  const subprojectsByParent = useMemo(() => {
    const map = new Map<string, number>();
    for (const project of projects) {
      if (!project.parentId || project.archived) continue;
      map.set(project.parentId, (map.get(project.parentId) ?? 0) + 1);
    }
    return map;
  }, [projects]);

  const normalizedQuery = query.trim().toLowerCase();
  const visibleProjects = (tab === "active" ? activeProjects : archivedProjects).filter(
    (project) =>
      !normalizedQuery ||
      project.name.toLowerCase().includes(normalizedQuery) ||
      project.description.toLowerCase().includes(normalizedQuery),
  );

  const handleRestore = async (projectId: string, projectName: string) => {
    await setArchived(projectId, false);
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
        description="Карта направлений по приоритетам P1–P3"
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

      {error ? <InfoNote>{error}</InfoNote> : null}

      {loading && !loaded && projects.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-10 text-[14px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Загружаем проекты…
        </div>
      ) : visibleProjects.length === 0 ? (
        <EmptyState
          icon={<FolderPlus />}
          title={
            normalizedQuery
              ? "Ничего не найдено"
              : tab === "archive"
                ? "Архив пуст"
                : "Проектов пока нет"
          }
          description={
            normalizedQuery
              ? "Попробуйте изменить запрос или выбрать другой раздел."
              : tab === "archive"
                ? "Архивированные проекты будут появляться здесь и сохранят все задачи, подпроекты и материалы."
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
              activeTasksCount={project.treeActiveTasksCount ?? project.activeTasksCount}
              subprojectsCount={project.subprojectsCount ?? subprojectsByParent.get(project.id) ?? 0}
              onRestore={
                project.archived
                  ? () => void handleRestore(project.id, project.name)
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
        Создать проект или подпроект
      </Link>
    </div>
  );
}
