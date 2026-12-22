"use client";

import { Folder, FolderPlus } from "lucide-react";
import type { Project } from "@/entities/project/model/types";
import {
  TASK_PRIORITY_LABELS,
  type VoiceDraftTask,
} from "@/entities/task/model/types";
import { cn } from "@/shared/lib/cn";
import { describeDueDate } from "@/shared/lib/date";
import { revealDelay } from "@/shared/lib/motion";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox } from "@/shared/ui/checkbox";
import { DraftTaskEditor } from "./draft-task-editor";

export function DraftTaskCard({
  draft,
  index,
  project,
  projects,
  editing,
  onToggleSelected,
  onToggleEditing,
  onUpdate,
}: {
  draft: VoiceDraftTask;
  index: number;
  project?: Project;
  projects: Project[];
  editing: boolean;
  onToggleSelected: (checked: boolean) => void;
  onToggleEditing: () => void;
  onUpdate: (patch: Partial<VoiceDraftTask>) => void;
}) {
  const due = describeDueDate(draft.dueDate);

  return (
    <Card
      style={revealDelay(index)}
      className={cn(
        "reveal-item p-4 transition-opacity duration-200",
        !draft.selected && "opacity-60",
      )}
    >
      <div className="flex items-start gap-3">
        <Checkbox
          checked={draft.selected}
          onCheckedChange={onToggleSelected}
          label={`Добавить задачу «${draft.title}»`}
          className="mt-0.5"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              Задача {index + 1}
            </span>
            <button
              type="button"
              onClick={onToggleEditing}
              className="rounded text-[13px] font-semibold text-primary underline-offset-4 outline-none transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              {editing ? "Готово" : "Изменить"}
            </button>
          </div>

          {editing ? (
            <DraftTaskEditor draft={draft} index={index} projects={projects} onChange={onUpdate} />
          ) : (
            <>
              <p className="mt-1.5 text-[15px] font-semibold leading-snug text-foreground text-pretty">
                {draft.title.trim() || "Без названия"}
              </p>
              {project ? (
                <p className="mt-1.5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-primary-soft-foreground">
                  <Folder className="size-3.5" aria-hidden="true" />
                  {project.name}
                </p>
              ) : (
                <Button variant="primary-soft" size="sm" className="mt-2" onClick={onToggleEditing}>
                  <FolderPlus className="size-4" aria-hidden="true" />
                  Указать проект
                </Button>
              )}
              <p className="mt-1.5 text-[13px] leading-snug text-muted-foreground">
                {due.label}
                {draft.dueTime ? ` · ${draft.dueTime}` : ""} · {TASK_PRIORITY_LABELS[draft.priority]}
              </p>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}
