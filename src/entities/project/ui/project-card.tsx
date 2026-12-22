import type { CSSProperties } from "react";
import Link from "next/link";
import { ChevronRight, Folder, RotateCcw } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { IconTile } from "@/shared/ui/icon-tile";
import { tasksCountLabel } from "@/shared/lib/date";
import type { Project } from "../model/types";

export function ProjectCard({
  project,
  activeTasksCount,
  onRestore,
  style,
}: {
  project: Project;
  activeTasksCount: number;
  onRestore?: () => void;
  style?: CSSProperties;
}) {
  return (
    <Card style={style} className="reveal-item overflow-hidden">
      <Link
        href={`/projects/${project.id}`}
        className="group flex items-center gap-3 px-4 py-3.5 outline-none transition-colors duration-200 hover:bg-secondary/40 focus-visible:bg-secondary/40"
      >
        <IconTile tone={project.archived ? "neutral" : "primary"}>
          <Folder aria-hidden="true" />
        </IconTile>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold leading-snug text-foreground">
            {project.name}
          </span>
          <span className="mt-0.5 block text-[13px] leading-relaxed text-muted-foreground">
            {project.archived ? "В архиве" : `${tasksCountLabel(activeTasksCount)} в работе`}
          </span>
        </span>
        <ChevronRight
          className="size-4.5 shrink-0 text-muted-foreground/70 transition-transform duration-200 group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      </Link>
      {onRestore ? (
        <div className="border-t border-border/80 px-4 py-2.5">
          <Button size="sm" variant="secondary" onClick={onRestore} className="w-full">
            <RotateCcw className="size-4" aria-hidden="true" />
            Восстановить проект
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
