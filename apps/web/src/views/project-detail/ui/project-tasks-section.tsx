"use client";

import { useState } from "react";
import type { Task } from "@/entities/task/model/types";
import { TaskItem } from "@/entities/task/ui/task-item";
import { revealDelay } from "@/shared/lib/motion";
import { CardList } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/empty-state";
import { SegmentedTabs } from "@/shared/ui/segmented-tabs";

type TaskTab = "active" | "closed";

export function ProjectTasksSection({
  activeTasks,
  closedTasks,
  todayKey,
  onToggle,
}: {
  activeTasks: Task[];
  closedTasks: Task[];
  todayKey: string;
  onToggle: (taskId: string) => void;
}) {
  const [taskTab, setTaskTab] = useState<TaskTab>("active");
  const visibleTasks = taskTab === "active" ? activeTasks : closedTasks;

  return (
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
        onChange={(value) => setTaskTab(value as TaskTab)}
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
        <div key={taskTab} className="animate-fade-in">
          <CardList>
            {visibleTasks.map((task, index) => (
              <TaskItem
                key={task.id}
                task={task}
                context="project"
                todayKey={todayKey}
                onToggle={onToggle}
                href={task.status === "IN_PROGRESS" ? `/tasks/${task.id}` : undefined}
                style={revealDelay(index)}
              />
            ))}
          </CardList>
        </div>
      )}
    </section>
  );
}
