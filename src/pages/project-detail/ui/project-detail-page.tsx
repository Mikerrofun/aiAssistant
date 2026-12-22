"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, FileText, Folder, MoreHorizontal, Plus, RotateCcw } from "lucide-react";
import { useProjectStore } from "@/entities/project/model/store";
import { PROJECT_ENTRY_KIND_LABELS, type ProjectEntryKind } from "@/entities/project/model/types";
import { useTaskStore } from "@/entities/task/model/store";
import { TaskItem } from "@/entities/task/ui/task-item";
import { useAuditStore } from "@/entities/audit/model/store";
import { AddEntrySheet } from "@/features/project-entries/ui/add-entry-sheet";
import { buttonStyles, Button } from "@/shared/ui/button";
import { Card, CardList } from "@/shared/ui/card";
import { Chip, type ChipTone } from "@/shared/ui/chip";
import { EmptyState } from "@/shared/ui/empty-state";
import { IconTile } from "@/shared/ui/icon-tile";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";
import { SegmentedTabs } from "@/shared/ui/segmented-tabs";
import { SectionHeader } from "@/shared/ui/section-header";
import { Sheet } from "@/shared/ui/sheet";
import { formatDateTime, getTodayKey, tasksCountLabel, timeToMinutes } from "@/shared/lib/date";

const ENTRY_TONES: Record<ProjectEntryKind, ChipTone> = {
  NOTE: "neutral",
  DECISION: "primary",
  AGREEMENT: "success",
  MATERIAL: "outline",
  CONTEXT: "neutral",
};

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

  const [taskTab, setTaskTab] = useState<"active" | "closed">("active");
  const [entrySheetOpen, setEntrySheetOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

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

  const projectTasks = tasks.filter((task) => task.projectId === project.id);
  const activeTasks = projectTasks
    .filter((task) => task.status === "IN_PROGRESS")
    .sort((a, b) => {
      if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
      return timeToMinutes(a.dueTime) - timeToMinutes(b.dueTime);
    });
  const closedTasks = projectTasks
    .filter((task) => task.status !== "IN_PROGRESS")
    .sort((a, b) => (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt));

  const projectEntries = entries
    .filter((entry) => entry.projectId === project.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const visibleTasks = taskTab === "active" ? activeTasks : closedTasks;
  const todayKey = getTodayKey();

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
      <div className="space-y-3">
        <div className="flex items-start gap-3">
          <IconTile size="lg" tone={project.archived ? "neutral" : "primary"}>
            <Folder aria-hidden="true" />
          </IconTile>
          <div className="min-w-0 flex-1 pt-0.5">
            <h1 className="font-display text-[24px] font-extrabold leading-[1.15] tracking-[-0.02em] text-foreground text-balance">
              {project.name}
            </h1>
            <p className="mt-1 text-[13px] font-medium text-muted-foreground">
              {project.archived ? "Проект в архиве" : `${tasksCountLabel(activeTasks.length)} в работе`}
            </p>
          </div>
          <button
            type="button"
            aria-label="Действия с проектом"
            onClick={() => setMenuOpen(true)}
            className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <MoreHorizontal className="size-5" aria-hidden="true" />
          </button>
        </div>

        {project.description ? (
          <p className="text-sm leading-relaxed text-muted-foreground text-pretty">
            {project.description}
          </p>
        ) : null}

        {project.archived ? (
          <InfoNote>
            Проект в архиве: задачи и материалы сохранены, но скрыты из активных представлений.
            Восстановить проект можно через меню «…».
          </InfoNote>
        ) : (
          <Link
            href={`/tasks/new?project=${project.id}`}
            className={buttonStyles({ size: "lg", className: "w-full" })}
          >
            <Plus className="size-5" aria-hidden="true" />
            Добавить задачу
          </Link>
        )}
      </div>

      <section aria-labelledby="project-tasks-heading" className="space-y-3">
        <h2
          id="project-tasks-heading"
          className="font-display text-[20px] font-bold tracking-[-0.015em] text-foreground"
        >
          Задачи
        </h2>
        <SegmentedTabs
          ariaLabel="Задачи проекта"
          items={[
            { value: "active", label: "В работе", count: activeTasks.length },
            { value: "closed", label: "Закрытые", count: closedTasks.length },
          ]}
          value={taskTab}
          onChange={(value) => setTaskTab(value as "active" | "closed")}
        />

        {visibleTasks.length === 0 ? (
          <EmptyState
            title={taskTab === "active" ? "Активных задач нет" : "Закрытых задач нет"}
            description={
              taskTab === "active"
                ? "Добавьте задачу или надиктуйте её голосом — она появится в этом проекте."
                : "Выполненные и отменённые задачи будут сохраняться здесь."
            }
          />
        ) : (
          <CardList>
            {visibleTasks.map((task) => (
              <TaskItem
                key={task.id}
                task={task}
                context="project"
                todayKey={todayKey}
                onToggle={handleToggle}
                href={task.status === "IN_PROGRESS" ? `/tasks/${task.id}` : undefined}
              />
            ))}
          </CardList>
        )}
      </section>

      <section aria-labelledby="project-materials-heading" className="space-y-3">
        <SectionHeader
          id="project-materials-heading"
          title="Материалы"
          subtitle="Заметки, решения, договорённости и документы проекта"
          action={
            !project.archived ? (
              <Button variant="primary-soft" size="sm" onClick={() => setEntrySheetOpen(true)}>
                <Plus className="size-4" aria-hidden="true" />
                Добавить
              </Button>
            ) : undefined
          }
        />

        {projectEntries.length === 0 ? (
          <EmptyState
            icon={<FileText />}
            title="Материалов пока нет"
            description="Добавьте заметку, решение или договорённость — ассистент будет учитывать их в контексте проекта."
          />
        ) : (
          <div className="space-y-2.5">
            {projectEntries.map((entry) => (
              <Card key={entry.id} className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <Chip tone={ENTRY_TONES[entry.kind]}>
                    {PROJECT_ENTRY_KIND_LABELS[entry.kind]}
                  </Chip>
                  <span className="text-[12px] text-muted-foreground">
                    {formatDateTime(entry.createdAt)}
                  </span>
                </div>
                <h3 className="mt-2 text-[15px] font-semibold leading-snug text-foreground text-pretty">
                  {entry.title}
                </h3>
                <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground text-pretty">
                  {entry.body}
                </p>
              </Card>
            ))}
          </div>
        )}
      </section>

      {!project.archived ? (
        <AddEntrySheet
          open={entrySheetOpen}
          onClose={() => setEntrySheetOpen(false)}
          projectId={project.id}
          projectName={project.name}
        />
      ) : null}

      <Sheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={project.name}
        description={project.archived ? "Проект находится в архиве." : "Управление проектом"}
      >
        {project.profile ? (
          <div className="mb-4 rounded-xl bg-secondary/60 px-3.5 py-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              Краткий профиль для ИИ
            </p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-foreground text-pretty">
              {project.profile}
            </p>
          </div>
        ) : null}

        <div className="space-y-2">
          <Button
            variant={project.archived ? "primary-soft" : "secondary"}
            className="w-full justify-start"
            onClick={handleToggleArchive}
          >
            {project.archived ? (
              <RotateCcw className="size-4" aria-hidden="true" />
            ) : (
              <Archive className="size-4" aria-hidden="true" />
            )}
            {project.archived ? "Восстановить проект" : "Перенести в архив"}
          </Button>
          <Button variant="ghost" className="w-full" onClick={() => setMenuOpen(false)}>
            Закрыть
          </Button>
        </div>

        <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">
          Проект не удаляется: задачи и материалы сохранятся и вернутся после восстановления.
        </p>
      </Sheet>
    </div>
  );
}
