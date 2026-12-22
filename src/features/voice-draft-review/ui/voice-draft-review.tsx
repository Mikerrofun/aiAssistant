"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Folder, FolderPlus, Pause, Play } from "lucide-react";
import { useProjectStore } from "@/entities/project/model/store";
import { useTaskStore } from "@/entities/task/model/store";
import { TASK_PRIORITY_LABELS, type TaskPriority } from "@/entities/task/model/types";
import { useAuditStore } from "@/entities/audit/model/store";
import { describeDueDate, pluralizeRu, tasksCountLabel } from "@/shared/lib/date";
import { cn } from "@/shared/lib/cn";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox } from "@/shared/ui/checkbox";
import { Input, Select } from "@/shared/ui/field";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";
import { StickyBar } from "@/shared/ui/sticky-bar";
import { Waveform } from "@/features/voice-recording/ui/waveform";

export function VoiceDraftReview() {
  const router = useRouter();
  const drafts = useTaskStore((state) => state.voiceDraft);
  const updateVoiceDraft = useTaskStore((state) => state.updateVoiceDraft);
  const confirmVoiceDraft = useTaskStore((state) => state.confirmVoiceDraft);
  const projects = useProjectStore((state) => state.projects);
  const logAudit = useAuditStore((state) => state.log);

  const [playing, setPlaying] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const activeProjects = projects.filter((project) => !project.archived);
  const selectedDrafts = drafts.filter((draft) => draft.selected);
  const missingPositions = drafts
    .map((draft, index) => (draft.selected && !draft.projectId ? index + 1 : null))
    .filter((value): value is number => value !== null);
  const emptyTitle = selectedDrafts.some((draft) => !draft.title.trim());

  const canConfirm = selectedDrafts.length > 0 && missingPositions.length === 0 && !emptyTitle;

  let warning: string | null = null;
  if (missingPositions.length === 1) {
    warning = `Укажите проект задачи ${missingPositions[0]} или снимите её отметку.`;
  } else if (missingPositions.length > 1) {
    warning = `Укажите проекты для задач ${missingPositions.join(", ")} или снимите их отметки.`;
  } else if (selectedDrafts.length > 0 && emptyTitle) {
    warning = "У выбранных задач должно быть название.";
  }

  const handleConfirm = () => {
    if (!canConfirm) return;
    const created = confirmVoiceDraft();
    logAudit({
      category: "VOICE",
      title: "Задачи из голосовой диктовки созданы",
      detail: `${created} ${pluralizeRu(created, ["задача", "задачи", "задач"])} · подтверждено пользователем`,
    });
    router.push("/");
  };

  const handleCancel = () => {
    logAudit({
      category: "VOICE",
      title: "Голосовая диктовка отменена",
      detail: "Задачи не были созданы",
      outcome: "CANCELLED",
    });
    router.push("/");
  };

  return (
    <div className="flex min-h-full flex-col pt-5">
      <div className="flex-1 space-y-5">
        <PageHeading
          title="Проверка задач"
          description="Снимите галочку, если задачу не нужно добавлять."
        />

        <Card className="flex items-center gap-3 p-3">
          <button
            type="button"
            onClick={() => setPlaying((value) => !value)}
            aria-label={playing ? "Пауза записи" : "Воспроизвести запись"}
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary outline-none transition-colors hover:bg-primary-soft/75 focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            {playing ? (
              <Pause className="size-4.5 fill-current" aria-hidden="true" />
            ) : (
              <Play className="size-4.5 fill-current" aria-hidden="true" />
            )}
          </button>
          <Waveform active={playing} tone="primary" maxHeight={32} className="h-9 min-w-0 flex-1" />
          <span className="shrink-0 text-[13px] font-medium tabular-nums text-muted-foreground">
            0:24
          </span>
        </Card>

        <h2 className="font-display text-[18px] font-bold tracking-[-0.01em] text-foreground">
          Найдено {tasksCountLabel(drafts.length)}
        </h2>

        {drafts.length === 0 ? (
          <InfoNote>Черновики задач не найдены. Запишите голосовое сообщение ещё раз.</InfoNote>
        ) : (
          <div className="space-y-3">
            {drafts.map((draft, index) => {
              const project = projects.find((item) => item.id === draft.projectId);
              const editing = editingId === draft.id;
              const due = describeDueDate(draft.dueDate);

              return (
                <Card key={draft.id} className={cn("p-4", !draft.selected && "opacity-60")}>
                  <div className="flex items-start gap-3">
                    <Checkbox
                      checked={draft.selected}
                      onCheckedChange={(checked) => {
                        updateVoiceDraft(draft.id, { selected: checked });
                        if (!checked && editing) setEditingId(null);
                      }}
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
                          onClick={() => setEditingId(editing ? null : draft.id)}
                          className="rounded text-[13px] font-semibold text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
                        >
                          {editing ? "Готово" : "Изменить"}
                        </button>
                      </div>

                      {editing ? (
                        <div className="mt-2.5 space-y-2.5">
                          <Input
                            aria-label={`Название задачи ${index + 1}`}
                            value={draft.title}
                            onChange={(event) => updateVoiceDraft(draft.id, { title: event.target.value })}
                            placeholder="Название задачи"
                            className="h-11"
                          />
                          <Select
                            aria-label={`Проект задачи ${index + 1}`}
                            value={draft.projectId ?? ""}
                            onChange={(event) =>
                              updateVoiceDraft(draft.id, { projectId: event.target.value || null })
                            }
                          >
                            <option value="" disabled>
                              Выберите проект
                            </option>
                            {activeProjects.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name}
                              </option>
                            ))}
                          </Select>
                          <div className="grid grid-cols-2 gap-2">
                            <Input
                              type="date"
                              aria-label={`Дата задачи ${index + 1}`}
                              value={draft.dueDate}
                              onChange={(event) =>
                                updateVoiceDraft(draft.id, { dueDate: event.target.value })
                              }
                              className="h-11 pr-2.5"
                            />
                            <Input
                              type="time"
                              aria-label={`Время задачи ${index + 1}`}
                              value={draft.dueTime ?? ""}
                              onChange={(event) =>
                                updateVoiceDraft(draft.id, { dueTime: event.target.value || null })
                              }
                              className="h-11 pr-2.5"
                            />
                          </div>
                          <Select
                            aria-label={`Приоритет задачи ${index + 1}`}
                            value={draft.priority}
                            onChange={(event) =>
                              updateVoiceDraft(draft.id, { priority: event.target.value as TaskPriority })
                            }
                          >
                            {Object.entries(TASK_PRIORITY_LABELS).map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </Select>
                        </div>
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
                            <Button
                              variant="primary-soft"
                              size="sm"
                              className="mt-2"
                              onClick={() => setEditingId(draft.id)}
                            >
                              <FolderPlus className="size-4" aria-hidden="true" />
                              Указать проект
                            </Button>
                          )}
                          <p className="mt-1.5 text-[13px] leading-snug text-muted-foreground">
                            {due.label}
                            {draft.dueTime ? ` · ${draft.dueTime}` : ""} ·{" "}
                            {TASK_PRIORITY_LABELS[draft.priority]}
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        {warning ? <InfoNote tone="warning">{warning}</InfoNote> : null}
      </div>

      <StickyBar>
        <Button size="lg" className="w-full" disabled={!canConfirm} onClick={handleConfirm}>
          <Check className="size-[18px]" aria-hidden="true" />
          Подтвердить выбранные
        </Button>
        <Button variant="ghost" className="mt-1 w-full" onClick={handleCancel}>
          Отменить
        </Button>
      </StickyBar>
    </div>
  );
}
