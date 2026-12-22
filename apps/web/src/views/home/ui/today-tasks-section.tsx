import Link from "next/link";
import { Mic, Plus } from "lucide-react";
import type { Project } from "@/entities/project/model/types";
import type { Task } from "@/entities/task/model/types";
import { TaskItem } from "@/entities/task/ui/task-item";
import { revealDelay } from "@/shared/lib/motion";
import { CardList } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/empty-state";
import { SectionHeader } from "@/shared/ui/section-header";

export function TodayTasksSection({
  tasks,
  projectById,
  todayKey,
  onToggle,
}: {
  tasks: Task[];
  projectById: Map<string, Project>;
  todayKey: string;
  onToggle: (id: string) => void;
}) {
  return (
    <section aria-labelledby="today-heading" className="space-y-3">
      <SectionHeader
        id="today-heading"
        title="Сегодня"
        action={
          <Link
            href="/tasks/new"
            className="inline-flex items-center gap-1 rounded-lg px-1 py-0.5 text-[13px] font-semibold text-primary outline-none transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <Plus className="size-4" aria-hidden="true" />
            Задача
          </Link>
        }
      />

      {tasks.length === 0 ? (
        <EmptyState
          icon={<Mic />}
          title="На сегодня задач нет"
          description="Добавьте задачу вручную или надиктуйте её голосом — ассистент сам оформит черновик."
        />
      ) : (
        <CardList>
          {tasks.map((task, index) => (
            <TaskItem
              key={task.id}
              task={task}
              context="home"
              projectName={projectById.get(task.projectId ?? "")?.name ?? "Без проекта"}
              todayKey={todayKey}
              onToggle={onToggle}
              href={task.status === "IN_PROGRESS" ? `/tasks/${task.id}` : undefined}
              style={revealDelay(index)}
            />
          ))}
        </CardList>
      )}
    </section>
  );
}
