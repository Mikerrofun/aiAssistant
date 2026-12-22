import type { VoiceDraftTask } from "@/entities/task/model/types";
import { getTodayKey } from "@/shared/lib/date";

export const MOCK_RECORDING_SECONDS = 24;

export function createSeedVoiceDraft(): VoiceDraftTask[] {
  const today = getTodayKey();

  return [
    {
      id: "voice-draft-1",
      selected: true,
      title: "Подготовить презентацию для Ассамблеи народов мира",
      projectId: "impact",
      dueDate: today,
      dueTime: null,
      priority: "NORMAL",
    },
    {
      id: "voice-draft-2",
      selected: true,
      title: "Отправить приглашение экспертам",
      projectId: null,
      dueDate: today,
      dueTime: null,
      priority: "NORMAL",
    },
  ];
}
