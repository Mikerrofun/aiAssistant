"use client";

import Link from "next/link";
import { ArrowRight, Mic, Plus } from "lucide-react";
import { useProjectStore } from "@/entities/project/model/store";
import { ProjectCard } from "@/entities/project/ui/project-card";
import { useSettingsStore } from "@/entities/settings/model/store";
import { useTaskStore } from "@/entities/task/model/store";
import { TaskItem } from "@/entities/task/ui/task-item";
import { formatDateUpper, getTodayKey, pluralizeRu, timeToMinutes } from "@/shared/lib/date";
import { CardList } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/empty-state";
import { PageHeading } from "@/shared/ui/page-heading";
import { SectionHeader } from "@/shared/ui/section-header";

export function HomePage() {
  const projects = useProjectStore((state) => state.projects);
  const tasks = useTaskStore((state) => state.tasks);
  const toggleTask = useTaskStore((state) => state.toggleTask);
  const userName = useSettingsStore((state) => state.userName);

  const todayKey = getTodayKey();
  const projectById = new Map(projects.map((project) => [project.id, project]));

  const todaysTasks = tasks
    .filter(
      (task) =>
        task.dueDate === todayKey && task.status !== "CANCELLED" && task.projectId !== null,
    )
    .sort((a, b) => {
      const aDone = a.status === "COMPLETED" ? 1 : 0;
      const bDone = b.status === "COMPLETED" ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      return timeToMinutes(a.dueTime) - timeToMinutes(b.dueTime);
    });

  const plannedCount = todaysTasks.filter((task) => task.status === "IN_PROGRESS").length;
  const plannedLabel =
    plannedCount === 0
      ? "На сегодня задач нет"
      : `На сегодня запланировано ${plannedCount} ${pluralizeRu(plannedCount, ["задача", "задачи", "задач"])}`;

  const activeCountByProject = (projectId: string) =>
    tasks.filter((task) => task.projectId === projectId && task.status === "IN_PROGRESS").length;

  const topProjects = projects
    .filter((project) => !project.archived)
    .slice()
    .sort((a, b) => activeCountByProject(b.id) - activeCountByProject(a.id))
    .slice(0, 3);

  return (
    <div className="space-y-6 pb-6 pt-5">
      <PageHeading
        eyebrow={formatDateUpper(todayKey)}
        title={`Привет, ${userName}`}
        description={plannedLabel}
      />

      <Link
        href="/voice"
        className="group flex items-center gap-3.5 rounded-[22px] bg-primary px-4 py-4 text-primary-foreground shadow-[0_18px_36px_-18px_var(--primary)] outline-none transition-transform focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-[0.99]"
      >
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary-foreground/15">
          <Mic className="size-5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-[17px] font-bold tracking-[-0.01em]">
            Диктовать задачу
          </span>
          <span className="mt-0.5 block text-[13px] text-primary-foreground/75">
            Можно назвать несколько задач
          </span>
        </span>
        <ArrowRight
          className="size-5 shrink-0 text-primary-foreground/80 transition-transform group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      </Link>

      <section aria-labelledby="today-heading" className="space-y-3">
        <SectionHeader
          id="today-heading"
          title="Сегодня"
          action={
            <Link
              href="/tasks/new"
              className="inline-flex items-center gap-1 rounded-lg px-1 py-0.5 text-[13px] font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <Plus className="size-4" aria-hidden="true" />
              Задача
            </Link>
          }
        />

        {todaysTasks.length === 0 ? (
          <EmptyState
            icon={<Mic />}
            title="На сегодня задач нет"
            description="Добавьте задачу вручную или надиктуйте её голосом — ассистент сам оформит черновик."
          />
        ) : (
          <CardList>
            {todaysTasks.map((task) => (
              <TaskItem
                key={task.id}
                task={task}
                context="home"
                projectName={projectById.get(task.projectId ?? "")?.name ?? "Без проекта"}
                todayKey={todayKey}
                onToggle={toggleTask}
                href={task.status === "IN_PROGRESS" ? `/tasks/${task.id}` : undefined}
              />
            ))}
          </CardList>
        )}
      </section>

      <section aria-labelledby="projects-heading" className="space-y-3">
        <SectionHeader
          id="projects-heading"
          title="Проекты"
          action={
            <Link
              href="/projects"
              className="rounded-lg px-1 py-0.5 text-[13px] font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              Все проекты
            </Link>
          }
        />

        {topProjects.length === 0 ? (
          <EmptyState
            title="Проектов пока нет"
            description="Создайте первый проект, чтобы задачи и материалы группировались по направлениям."
          />
        ) : (
          <div className="space-y-2.5">
            {topProjects.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                activeTasksCount={activeCountByProject(project.id)}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
