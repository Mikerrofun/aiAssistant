"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarCheck, CalendarClock, CalendarDays, CheckCircle2, Folder, Plus } from "lucide-react";
import { useProjectStore } from "@/entities/project/model/store";
import { useTaskStore } from "@/entities/task/model/store";
import { TaskItem } from "@/entities/task/ui/task-item";
import { useAuditStore } from "@/entities/audit/model/store";
import type { Task } from "@/entities/task/model/types";
import {
  formatDateWithWeekday,
  formatLongDate,
  getTodayKey,
  shiftDateKey,
  tasksCountLabel,
  timeToMinutes,
} from "@/shared/lib/date";
import { buttonStyles } from "@/shared/ui/button";
import { CardList } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/empty-state";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";
import { SegmentedTabs } from "@/shared/ui/segmented-tabs";

type SummaryTab = "today" | "tomorrow" | "overdue";

const TAB_TITLES: Record<SummaryTab, string> = {
  today: "Сегодня",
  tomorrow: "Завтра",
  overdue: "Просрочено",
};

function sortByTime(tasks: Task[]) {
  return tasks
    .slice()
    .sort((a, b) => timeToMinutes(a.dueTime) - timeToMinutes(b.dueTime));
}

export function SummaryPage() {
  const projects = useProjectStore((state) => state.projects);
  const tasks = useTaskStore((state) => state.tasks);
  const toggleTask = useTaskStore((state) => state.toggleTask);
  const logAudit = useAuditStore((state) => state.log);
  const [tab, setTab] = useState<SummaryTab>("today");

  const todayKey = getTodayKey();
  const tomorrowKey = shiftDateKey(todayKey, 1);
  const activeTasks = tasks.filter((task) => task.status === "IN_PROGRESS");

  const grouped: Record<SummaryTab, Task[]> = {
    today: sortByTime(activeTasks.filter((task) => task.dueDate === todayKey)),
    tomorrow: sortByTime(activeTasks.filter((task) => task.dueDate === tomorrowKey)),
    overdue: activeTasks
      .filter((task) => task.dueDate < todayKey)
      .sort((a, b) => {
        if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
        return timeToMinutes(a.dueTime) - timeToMinutes(b.dueTime);
      }),
  };

  const projectOrder = new Map(projects.map((project, index) => [project.id, index]));
  const projectById = new Map(projects.map((project) => [project.id, project]));

  const currentTasks = grouped[tab];

  const groupMap = new Map<string, Task[]>();
  for (const task of currentTasks) {
    const key = task.projectId ?? "none";
    const bucket = groupMap.get(key);
    if (bucket) {
      bucket.push(task);
    } else {
      groupMap.set(key, [task]);
    }
  }
  const taskGroups = Array.from(groupMap.entries()).sort(
    (a, b) => (projectOrder.get(a[0]) ?? Number.MAX_SAFE_INTEGER) - (projectOrder.get(b[0]) ?? Number.MAX_SAFE_INTEGER),
  );

  const handleToggle = (taskId: string) => {
    const task = currentTasks.find((item) => item.id === taskId);
    if (!task) return;
    toggleTask(taskId);
    logAudit({
      category: "TASK",
      title: "Задача отмечена выполненной",
      detail: `«${task.title}»`,
    });
  };

  const metaFor = (task: Task): string => {
    if (tab === "overdue") {
      return `Просрочено · ${formatLongDate(task.dueDate)}${task.dueTime ? ` · ${task.dueTime}` : ""}`;
    }
    return task.dueTime ?? "Без времени";
  };

  return (
    <div className="space-y-5 pb-6 pt-5">
      <PageHeading title="Сводка" description={formatDateWithWeekday(todayKey)} />

      <SegmentedTabs
        ariaLabel="Период сводки"
        variant="solid"
        items={[
          { value: "today", label: "Сегодня" },
          { value: "tomorrow", label: "Завтра" },
          { value: "overdue", label: "Просрочено" },
        ]}
        value={tab}
        onChange={(value) => setTab(value as SummaryTab)}
      />

      <h2 className="font-display text-[18px] font-bold tracking-[-0.01em] text-foreground">
        {TAB_TITLES[tab]} · {tasksCountLabel(currentTasks.length)}
      </h2>

      {currentTasks.length === 0 ? (
        <>
          {tab === "today" ? (
            <EmptyState
              icon={<CalendarDays />}
              title="На сегодня задач нет"
              description="Добавьте задачу вручную или надиктуйте её голосом — она появится в сводке."
              action={
                <Link href="/tasks/new" className={buttonStyles({ variant: "primary-soft", size: "sm" })}>
                  <Plus className="size-4" aria-hidden="true" />
                  Добавить задачу
                </Link>
              }
            />
          ) : null}
          {tab === "tomorrow" ? (
            <EmptyState
              icon={<CalendarClock />}
              title="На завтра задач нет"
              description="Задачи на завтра появятся здесь, даже если точное время не указано."
            />
          ) : null}
          {tab === "overdue" ? (
            <EmptyState
              icon={<CheckCircle2 />}
              title="Просроченных задач нет"
              description="Все активные задачи идут по сроку."
            />
          ) : null}
        </>
      ) : (
        <div className="space-y-4">
          {taskGroups.map(([projectId, groupTasks]) => (
            <section key={projectId} className="space-y-2">
              <div className="flex items-center gap-2 px-1 text-[13px] font-semibold text-primary-soft-foreground">
                <Folder className="size-4" aria-hidden="true" />
                {projectById.get(projectId)?.name ?? "Без проекта"}
              </div>
              <CardList>
                {groupTasks.map((task) => (
                  <TaskItem
                    key={task.id}
                    task={task}
                    context="summary"
                    metaOverride={metaFor(task)}
                    todayKey={todayKey}
                    onToggle={handleToggle}
                    href={`/tasks/${task.id}`}
                  />
                ))}
              </CardList>
            </section>
          ))}

          {tab === "overdue" ? (
            <InfoNote icon={<CalendarCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}>
              Просроченные задачи остаются в работе. Если просрочка превысит три дня, ассистент
              предложит оставить, перенести, выполнить или отменить задачу.
            </InfoNote>
          ) : null}
        </div>
      )}
    </div>
  );
}
