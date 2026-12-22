"use client";

import { Check } from "lucide-react";
import { tasksCountLabel } from "@/shared/lib/date";
import { Button } from "@/shared/ui/button";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";
import { StickyBar } from "@/shared/ui/sticky-bar";
import { useVoiceDraftReview } from "../model/use-voice-draft-review";
import { DraftTaskCard } from "./draft-task-card";
import { VoicePreviewCard } from "./voice-preview-card";

export function VoiceDraftReview() {
  const {
    drafts,
    projects,
    activeProjects,
    recordingSeconds,
    playing,
    editingId,
    warning,
    canConfirm,
    togglePlay,
    toggleSelected,
    toggleEditing,
    updateDraft,
    confirm,
    cancel,
  } = useVoiceDraftReview();

  return (
    <div className="flex min-h-full flex-col pt-5">
      <div className="flex-1 space-y-5">
        <PageHeading
          title="Проверка задач"
          description="Снимите галочку, если задачу не нужно добавлять."
        />

        {recordingSeconds > 0 ? (
          <VoicePreviewCard
            playing={playing}
            seconds={recordingSeconds}
            onTogglePlay={togglePlay}
          />
        ) : null}

        <h2 className="font-display text-[18px] font-bold tracking-[-0.01em] text-foreground">
          Найдено {tasksCountLabel(drafts.length)}
        </h2>

        {drafts.length === 0 ? (
          <InfoNote>Черновики задач не найдены. Запишите голосовое сообщение ещё раз.</InfoNote>
        ) : (
          <div className="space-y-3">
            {drafts.map((draft, index) => (
              <DraftTaskCard
                key={draft.id}
                draft={draft}
                index={index}
                project={projects.find((item) => item.id === draft.projectId)}
                projects={activeProjects}
                editing={editingId === draft.id}
                onToggleSelected={(checked) => toggleSelected(draft.id, checked)}
                onToggleEditing={() => toggleEditing(draft.id)}
                onUpdate={(patch) => updateDraft(draft.id, patch)}
              />
            ))}
          </div>
        )}

        {warning ? <InfoNote tone="warning">{warning}</InfoNote> : null}
      </div>

      <StickyBar>
        <Button size="lg" className="w-full" disabled={!canConfirm} onClick={confirm}>
          <Check className="size-[18px]" aria-hidden="true" />
          Подтвердить выбранные
        </Button>
        <Button variant="ghost" className="mt-1 w-full" onClick={cancel}>
          Отменить
        </Button>
      </StickyBar>
    </div>
  );
}
