"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarClock, CalendarDays, CheckCircle2, Plus } from "lucide-react";
import { useAuditStore } from "@/entities/audit/model/store";
import { useProjectStore } from "@/entities/project/model/store";
import { useTaskStore } from "@/entities/task/model/store";
import type { Task } from "@/entities/task/model/types";
import {
  formatDateWithWeekday,
  getTodayKey,
  shiftDateKey,
  tasksCountLabel,
  timeToMinutes,
} from "@/shared/lib/date";
import { buttonStyles } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { PageHeading } from "@/shared/ui/page-heading";
import { SegmentedTabs } from "@/shared/ui/segmented-tabs";
import { TasksGroups, type TasksTab } from "./tasks-groups";

const TAB_TITLES: Record<TasksTab, string> = {
  today: "Сегодня",
  tomorrow: "Завтра",
  overdue: "Просрочено",
};

function sortByTime(tasks: Task[]) {
  return tasks.slice().sort((a, b) => timeToMinutes(a.dueTime) - timeToMinutes(b.dueTime));
}

export function TasksPage() {
  const projects = useProjectStore((state) => state.projects);
  const tasks = useTaskStore((state) => state.tasks);
  const toggleTask = useTaskStore((state) => state.toggleTask);
  const logAudit = useAuditStore((state) => state.log);
  const [tab, setTab] = useState<TasksTab>("today");

  const todayKey = getTodayKey();
  const tomorrowKey = shiftDateKey(todayKey, 1);

  const { taskGroups, projectById, currentTasks } = useMemo(() => {
    const activeTasks = tasks.filter((task) => task.status === "IN_PROGRESS");

    const grouped: Record<TasksTab, Task[]> = {
      today: sortByTime(activeTasks.filter((task) => task.dueDate === todayKey)),
      tomorrow: sortByTime(activeTasks.filter((task) => task.dueDate === tomorrowKey)),
      overdue: activeTasks
        .filter((task) => task.dueDate < todayKey)
        .sort((a, b) => {
          if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
          return timeToMinutes(a.dueTime) - timeToMinutes(b.dueTime);
        }),
    };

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

    const projectOrder = new Map(projects.map((project, index) => [project.id, index]));
    const taskGroups = Array.from(groupMap.entries()).sort(
      (a, b) =>
        (projectOrder.get(a[0]) ?? Number.MAX_SAFE_INTEGER) -
        (projectOrder.get(b[0]) ?? Number.MAX_SAFE_INTEGER),
    );
    const projectById = new Map(projects.map((project) => [project.id, project]));

    return { taskGroups, projectById, currentTasks: grouped[tab] };
  }, [tasks, projects, tab, todayKey, tomorrowKey]);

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

  return (
    <div className="space-y-5 pb-6 pt-5">
      <PageHeading
        title="Задачи"
        description={formatDateWithWeekday(todayKey)}
        action={
          <Link
            href="/tasks/new"
            aria-label="Добавить задачу"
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

      <SegmentedTabs
        ariaLabel="Период задач"
        variant="solid"
        items={[
          { value: "today", label: "Сегодня" },
          { value: "tomorrow", label: "Завтра" },
          { value: "overdue", label: "Просрочено" },
        ]}
        value={tab}
        onChange={(value) => setTab(value as TasksTab)}
      />

      <h2 className="font-display text-[18px] font-bold tracking-[-0.01em] text-foreground">
        {TAB_TITLES[tab]} · {tasksCountLabel(currentTasks.length)}
      </h2>

      <div key={tab} className="animate-fade-in">
        {currentTasks.length === 0 ? (
          <>
            {tab === "today" ? (
              <EmptyState
                icon={<CalendarDays />}
                title="На сегодня задач нет"
                description="Добавьте задачу вручную или надиктуйте её агенту — она появится здесь и в проекте."
                action={
                  <Link
                    href="/tasks/new"
                    className={buttonStyles({ variant: "primary-soft", size: "sm" })}
                  >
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
          <TasksGroups
            groups={taskGroups}
            projectById={projectById}
            tab={tab}
            todayKey={todayKey}
            onToggle={handleToggle}
          />
        )}
      </div>
    </div>
  );
}
