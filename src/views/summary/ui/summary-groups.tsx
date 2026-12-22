import { CalendarCheck, Folder } from "lucide-react";
import type { Project } from "@/entities/project/model/types";
import type { Task } from "@/entities/task/model/types";
import { TaskItem } from "@/entities/task/ui/task-item";
import { formatLongDate } from "@/shared/lib/date";
import { revealDelay } from "@/shared/lib/motion";
import { CardList } from "@/shared/ui/card";
import { InfoNote } from "@/shared/ui/info-note";

export type SummaryTab = "today" | "tomorrow" | "overdue";

export function SummaryGroups({
  groups,
  projectById,
  tab,
  todayKey,
  onToggle,
}: {
  groups: [string, Task[]][];
  projectById: Map<string, Project>;
  tab: SummaryTab;
  todayKey: string;
  onToggle: (taskId: string) => void;
}) {
  const metaFor = (task: Task): string => {
    if (tab === "overdue") {
      return `Просрочено · ${formatLongDate(task.dueDate)}${task.dueTime ? ` · ${task.dueTime}` : ""}`;
    }
    return task.dueTime ?? "Без времени";
  };

  let itemIndex = 0;

  return (
    <div className="space-y-4">
      {groups.map(([projectId, groupTasks], groupIndex) => (
        <section
          key={projectId}
          className="reveal-item space-y-2"
          style={revealDelay(groupIndex, 50, 5)}
        >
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
                onToggle={onToggle}
                href={`/tasks/${task.id}`}
                style={revealDelay(itemIndex++)}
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
  );
}
