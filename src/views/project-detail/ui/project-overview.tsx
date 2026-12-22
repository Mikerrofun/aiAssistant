import Link from "next/link";
import { Folder, MoreHorizontal, Plus } from "lucide-react";
import type { Project } from "@/entities/project/model/types";
import { tasksCountLabel } from "@/shared/lib/date";
import { buttonStyles } from "@/shared/ui/button";
import { IconButton } from "@/shared/ui/icon-button";
import { IconTile } from "@/shared/ui/icon-tile";
import { InfoNote } from "@/shared/ui/info-note";

export function ProjectOverview({
  project,
  activeTasksCount,
  onOpenMenu,
}: {
  project: Project;
  activeTasksCount: number;
  onOpenMenu: () => void;
}) {
  return (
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
            {project.archived ? "Проект в архиве" : `${tasksCountLabel(activeTasksCount)} в работе`}
          </p>
        </div>
        <IconButton
          onClick={onOpenMenu}
          aria-label="Действия с проектом"
          className="text-muted-foreground hover:text-foreground"
        >
          <MoreHorizontal className="size-5" aria-hidden="true" />
        </IconButton>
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
  );
}
