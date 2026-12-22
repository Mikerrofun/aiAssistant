"use client";

import { Archive, RotateCcw } from "lucide-react";
import type { Project } from "@/entities/project/model/types";
import { Button } from "@/shared/ui/button";
import { Sheet } from "@/shared/ui/sheet";

export function ProjectMenuSheet({
  open,
  onClose,
  project,
  onToggleArchive,
}: {
  open: boolean;
  onClose: () => void;
  project: Project;
  onToggleArchive: () => void;
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={project.name}
      description={project.archived ? "Проект находится в архиве." : "Управление проектом"}
    >
      {project.profile ? (
        <div className="mb-4 rounded-xl bg-secondary/60 px-3.5 py-3">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
            Краткий профиль для ИИ
          </p>
          <p className="mt-1.5 text-[13px] leading-relaxed text-foreground text-pretty">
            {project.profile}
          </p>
        </div>
      ) : null}

      <div className="space-y-2">
        <Button
          variant={project.archived ? "primary-soft" : "secondary"}
          className="w-full justify-start"
          onClick={onToggleArchive}
        >
          {project.archived ? (
            <RotateCcw className="size-4" aria-hidden="true" />
          ) : (
            <Archive className="size-4" aria-hidden="true" />
          )}
          {project.archived ? "Восстановить проект" : "Перенести в архив"}
        </Button>
        <Button variant="ghost" className="w-full" onClick={onClose}>
          Закрыть
        </Button>
      </div>

      <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">
        Проект не удаляется: задачи и материалы сохранятся и вернутся после восстановления.
      </p>
    </Sheet>
  );
}
