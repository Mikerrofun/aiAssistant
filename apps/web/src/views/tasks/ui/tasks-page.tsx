"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CalendarClock, CalendarDays, CheckCircle2, Loader2, Plus } from "lucide-react";
import { useAuditStore } from "@/entities/audit/model/store";
import { useProjectStore } from "@/entities/project/model/store";
import { PROJECT_PRIORITY_RANK } from "@/entities/project/model/types";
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
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";
import { SegmentedTabs } from "@/shared/ui/segmented-tabs";
import { TasksGroups, type TasksTab } from "./tasks-groups";

const TAB_TITLES: Record<TasksTab, string> = {
  today: "Сегодня",
  tomorrow: "Завтра",
  overdue: "Просрочено",
};

function taskPriorityRank(task: Task): number {
  return task.priority === "URGENT" ? 0 : 1;
}

function sortByPriorityAndTime(tasks: Task[]) {
  return tasks.slice().sort((a, b) => {
    const priorityDiff = taskPriorityRank(a) - taskPriorityRank(b);
    if (priorityDiff !== 0) return priorityDiff;
    return timeToMinutes(a.dueTime) - timeToMinutes(b.dueTime);
  });
}

export function TasksPage() {
  const projects = useProjectStore((state) => state.projects);
  const syncProjects = useProjectStore((state) => state.syncProjects);
  const tasks = useTaskStore((state) => state.tasks);
  const loading = useTaskStore((state) => state.loading);
  const loaded = useTaskStore((state) => state.loaded);
  const error = useTaskStore((state) => state.error);
  const syncTasks = useTaskStore((state) => state.syncTasks);
  const toggleTask = useTaskStore((state) => state.toggleTask);
  const logAudit = useAuditStore((state) => state.log);
  const [tab, setTab] = useState<TasksTab>("today");

  useEffect(() => {
    void Promise.all([syncProjects(), syncTasks()]);
  }, [syncProjects, syncTasks]);

  const todayKey = getTodayKey();
  const tomorrowKey = shiftDateKey(todayKey, 1);

  const { taskGroups, projectById, currentTasks } = useMemo(() => {
    const activeTasks = tasks.filter((task) => task.status === "IN_PROGRESS");

    const grouped: Record<TasksTab, Task[]> = {
      today: sortByPriorityAndTime(activeTasks.filter((task) => task.dueDate === todayKey)),
      tomorrow: sortByPriorityAndTime(activeTasks.filter((task) => task.dueDate === tomorrowKey)),
      overdue: activeTasks
        .filter((task) => task.dueDate !== null && task.dueDate < todayKey)
        .sort((a, b) => {
          const priorityDiff = taskPriorityRank(a) - taskPriorityRank(b);
          if (priorityDiff !== 0) return priorityDiff;
          const left = a.dueDate ?? "";
          const right = b.dueDate ?? "";
          if (left !== right) return left < right ? -1 : 1;
          return timeToMinutes(a.dueTime) - timeToMinutes(b.dueTime);
        }),
    };

    const projectById = new Map(projects.map((project) => [project.id, project]));
    const currentTasks = grouped[tab];
    const groupMap = new Map<string, Task[]>();

    for (const task of currentTasks) {
      const taskProject = task.projectId ? projectById.get(task.projectId) : undefined;
      const rootKey =
        task.parentProjectId ?? taskProject?.parentId ?? task.projectId ?? "none";
      const bucket = groupMap.get(rootKey);
      if (bucket) {
        bucket.push(task);
      } else {
        groupMap.set(rootKey, [task]);
      }
    }

    const taskGroups = Array.from(groupMap.entries()).sort((a, b) => {
      const leftProject = projectById.get(a[0]);
      const rightProject = projectById.get(b[0]);
      const leftPriority =
        leftProject?.priority ??
        a[1][0]?.parentProjectPriority ??
        a[1][0]?.projectPriority ??
        null;
      const rightPriority =
        rightProject?.priority ??
        b[1][0]?.parentProjectPriority ??
        b[1][0]?.projectPriority ??
        null;

      const leftRank = leftPriority ? PROJECT_PRIORITY_RANK[leftPriority] : 99;
      const rightRank = rightPriority ? PROJECT_PRIORITY_RANK[rightPriority] : 99;
      if (leftRank !== rightRank) return leftRank - rightRank;

      const leftName = leftProject?.name ?? a[1][0]?.parentProjectName ?? a[1][0]?.projectName ?? "яяя";
      const rightName = rightProject?.name ?? b[1][0]?.parentProjectName ?? b[1][0]?.projectName ?? "яяя";
      return leftName.localeCompare(rightName, "ru");
    });

    return { taskGroups, projectById, currentTasks };
  }, [tasks, projects, tab, todayKey, tomorrowKey]);

  const handleToggle = async (taskId: string) => {
    const task = currentTasks.find((item) => item.id === taskId);
    if (!task) return;
    await toggleTask(taskId);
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

      {error ? <InfoNote>{error}</InfoNote> : null}

      <h2 className="font-display text-[18px] font-bold tracking-[-0.01em] text-foreground">
        {TAB_TITLES[tab]} · {tasksCountLabel(currentTasks.length)}
      </h2>

      {loading && !loaded && tasks.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-10 text-[14px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Загружаем задачи…
        </div>
      ) : (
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
              onToggle={(id) => void handleToggle(id)}
            />
          )}
        </div>
      )}
    </div>
  );
}
