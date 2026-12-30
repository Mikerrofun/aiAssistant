"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronDown, Folder, MoreHorizontal, Plus, ShieldAlert } from "lucide-react";
import {
  PROJECT_LIFECYCLE_LABELS,
  type Project,
} from "@/entities/project/model/types";
import { cn } from "@/shared/lib/cn";
import { tasksCountLabel } from "@/shared/lib/date";
import { buttonStyles } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Chip } from "@/shared/ui/chip";
import { IconButton } from "@/shared/ui/icon-button";
import { IconTile } from "@/shared/ui/icon-tile";
import { InfoNote } from "@/shared/ui/info-note";

export function ProjectOverview({
  project,
  parent,
  activeTasksCount,
  onOpenMenu,
}: {
  project: Project;
  parent?: Project | null;
  activeTasksCount: number;
  onOpenMenu: () => void;
}) {
  const [rulesExpanded, setRulesExpanded] = useState(false);
  const hasContourRules = Boolean(project.roleSummary?.trim() || project.rules?.trim());

  return (
    <div className="space-y-3">
      {parent ? (
        <Link
          href={`/projects/${parent.id}`}
          className="inline-flex items-center gap-1.5 rounded-lg text-[13px] font-semibold text-primary outline-none transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          {parent.name}
        </Link>
      ) : null}

      <div className="flex items-start gap-3">
        <IconTile size="lg" tone={project.archived ? "neutral" : "primary"}>
          <Folder aria-hidden="true" />
        </IconTile>
        <div className="min-w-0 flex-1 pt-0.5">
          <h1 className="font-display text-[22px] font-extrabold leading-[1.18] tracking-[-0.02em] text-foreground text-balance">
            {project.name}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Chip tone={project.priority === "P1" ? "primary" : "neutral"}>{project.priority}</Chip>
            <Chip tone="outline">{PROJECT_LIFECYCLE_LABELS[project.lifecycle]}</Chip>
            {parent ? <Chip tone="neutral">Подпроект</Chip> : null}
          </div>
          <p className="mt-1.5 text-[13px] font-medium text-muted-foreground">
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

      {hasContourRules ? (
        <Card className="overflow-hidden">
          <button
            type="button"
            aria-expanded={rulesExpanded}
            onClick={() => setRulesExpanded((value) => !value)}
            className="flex w-full items-center justify-between gap-2 px-3.5 py-3 text-left outline-none transition-colors hover:bg-secondary/40 focus-visible:bg-secondary/40"
          >
            <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-foreground">
              <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
              Роль и правила контура
            </span>
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "size-4 shrink-0 text-muted-foreground transition-transform duration-200",
                rulesExpanded && "rotate-180",
              )}
            />
          </button>
          {rulesExpanded ? (
            <div className="animate-fade-in space-y-2.5 border-t border-border/80 px-3.5 pb-3.5 pt-3 text-[13px] leading-relaxed">
              {project.roleSummary ? (
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                    Роли
                  </p>
                  <p className="mt-0.5 text-foreground text-pretty">{project.roleSummary}</p>
                </div>
              ) : null}
              {project.rules ? (
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                    Правила и ограничения
                  </p>
                  <p className="mt-0.5 text-foreground text-pretty">{project.rules}</p>
                </div>
              ) : null}
            </div>
          ) : null}
        </Card>
      ) : null}

      {project.archived ? (
        <InfoNote>
          Проект в архиве: задачи, подпроекты и материалы сохранены, но скрыты из активных
          представлений. Восстановить проект можно через меню «…».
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
