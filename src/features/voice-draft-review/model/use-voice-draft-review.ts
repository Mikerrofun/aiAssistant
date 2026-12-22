"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuditStore } from "@/entities/audit/model/store";
import { useProjectStore } from "@/entities/project/model/store";
import { useTaskStore } from "@/entities/task/model/store";
import type { VoiceDraftTask } from "@/entities/task/model/types";
import { pluralizeRu } from "@/shared/lib/date";

export function useVoiceDraftReview() {
  const router = useRouter();
  const drafts = useTaskStore((state) => state.voiceDraft);
  const recordingSeconds = useTaskStore((state) => state.voiceRecordingSeconds);
  const updateVoiceDraft = useTaskStore((state) => state.updateVoiceDraft);
  const confirmVoiceDraft = useTaskStore((state) => state.confirmVoiceDraft);
  const projects = useProjectStore((state) => state.projects);
  const logAudit = useAuditStore((state) => state.log);

  const [playing, setPlaying] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const activeProjects = useMemo(() => projects.filter((project) => !project.archived), [projects]);
  const selectedDrafts = useMemo(() => drafts.filter((draft) => draft.selected), [drafts]);

  const missingPositions = useMemo(
    () =>
      drafts
        .map((draft, index) => (draft.selected && !draft.projectId ? index + 1 : null))
        .filter((value): value is number => value !== null),
    [drafts],
  );
  const emptyTitle = useMemo(
    () => selectedDrafts.some((draft) => !draft.title.trim()),
    [selectedDrafts],
  );

  const canConfirm = selectedDrafts.length > 0 && missingPositions.length === 0 && !emptyTitle;

  let warning: string | null = null;
  if (missingPositions.length === 1) {
    warning = `Укажите проект задачи ${missingPositions[0]} или снимите её отметку.`;
  } else if (missingPositions.length > 1) {
    warning = `Укажите проекты для задач ${missingPositions.join(", ")} или снимите их отметки.`;
  } else if (selectedDrafts.length > 0 && emptyTitle) {
    warning = "У выбранных задач должно быть название.";
  }

  const toggleSelected = (draftId: string, selected: boolean) => {
    updateVoiceDraft(draftId, { selected });
    if (!selected && editingId === draftId) setEditingId(null);
  };

  const toggleEditing = (draftId: string) => {
    setEditingId((current) => (current === draftId ? null : draftId));
  };

  const updateDraft = (draftId: string, patch: Partial<VoiceDraftTask>) => {
    updateVoiceDraft(draftId, patch);
  };

  const confirm = () => {
    if (!canConfirm) return;
    const created = confirmVoiceDraft();
    logAudit({
      category: "VOICE",
      title: "Задачи из голосовой диктовки созданы",
      detail: `${created} ${pluralizeRu(created, ["задача", "задачи", "задач"])} · подтверждено пользователем`,
    });
    router.push("/");
  };

  const cancel = () => {
    logAudit({
      category: "VOICE",
      title: "Голосовая диктовка отменена",
      detail: "Задачи не были созданы",
      outcome: "CANCELLED",
    });
    router.push("/");
  };

  return {
    drafts,
    projects,
    activeProjects,
    recordingSeconds,
    playing,
    editingId,
    warning,
    canConfirm,
    togglePlay: () => setPlaying((value) => !value),
    toggleSelected,
    toggleEditing,
    updateDraft,
    confirm,
    cancel,
  };
}
