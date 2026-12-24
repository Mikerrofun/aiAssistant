export type AssistantRunSource = "voice" | "text";
export type AssistantRunStage = "stt" | "validation" | "saving" | "done";
export type AssistantRunStatus = "PROCESSING" | "DONE" | "FAILED";

export interface AssistantRunHistoryItem {
  id: string;
  source: AssistantRunSource | null;
  stage: AssistantRunStage | null;
  status: AssistantRunStatus;
  text: string | null;
  error: string | null;
  createdAt: string;
}

export const RUN_STAGE_LABELS: Record<AssistantRunStage, string> = {
  stt: "Распознавание речи…",
  validation: "Очистка и проверка текста…",
  saving: "Сохранение результата…",
  done: "Готово",
};

export const RUN_ERROR_LABELS: Record<string, string> = {
  stt_failed: "Не удалось распознать аудио. Попробуйте ещё раз.",
  empty_transcript: "Не удалось распознать речь.",
  empty_text: "После обработки получился пустой текст.",
  save_failed: "Не удалось сохранить результат.",
  pipeline_failed: "Сбой обработки запуска. Попробуйте ещё раз.",
  prompt_not_configured: "Промпт обработки не настроен.",
};
