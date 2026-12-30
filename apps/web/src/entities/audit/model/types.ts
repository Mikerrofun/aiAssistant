export type AuditCategory = "TASK" | "PROJECT" | "CONTENT" | "VOICE" | "SETTINGS";
export type AuditOutcome = "DONE" | "PROCESSING" | "CANCELLED" | "ERROR";

export type AssistantRunSource = "voice" | "text";
export type AssistantRunStage = "stt" | "validation" | "routing" | "proposing" | "saving" | "done";
export type AssistantRunStatus = "PROCESSING" | "DONE" | "FAILED";

export const AUDIT_CATEGORY_LABELS: Record<AuditCategory, string> = {
  TASK: "Задачи",
  PROJECT: "Проекты",
  CONTENT: "Контент",
  VOICE: "Голос",
  SETTINGS: "Настройки",
};

export const AUDIT_OUTCOME_LABELS: Record<AuditOutcome, string> = {
  DONE: "Выполнено",
  PROCESSING: "В обработке",
  CANCELLED: "Отменено",
  ERROR: "Ошибка",
};

export interface AssistantRunHistoryItem {
  id: string;
  source: AssistantRunSource | null;
  stage: AssistantRunStage | null;
  status: AssistantRunStatus;
  text: string | null;
  error: string | null;
  createdAt: string;
}

export interface AuditRunMeta {
  source: AssistantRunSource | null;
  stage: AssistantRunStage | null;
  status: AssistantRunStatus;
}

export interface AuditEvent {
  id: string;
  category: AuditCategory;
  title: string;
  detail?: string;
  outcome: AuditOutcome;
  createdAt: string;
  runId?: string;
  run?: AuditRunMeta;
}
