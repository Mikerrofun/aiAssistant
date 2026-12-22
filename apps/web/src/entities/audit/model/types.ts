export type AuditCategory = "TASK" | "PROJECT" | "CONTENT" | "VOICE" | "SETTINGS";
export type AuditOutcome = "DONE" | "CANCELLED" | "ERROR";

export const AUDIT_CATEGORY_LABELS: Record<AuditCategory, string> = {
  TASK: "Задачи",
  PROJECT: "Проекты",
  CONTENT: "Контент",
  VOICE: "Голос",
  SETTINGS: "Настройки",
};

export const AUDIT_OUTCOME_LABELS: Record<AuditOutcome, string> = {
  DONE: "Выполнено",
  CANCELLED: "Отменено",
  ERROR: "Ошибка",
};

export interface AuditEvent {
  id: string;
  category: AuditCategory;
  title: string;
  detail?: string;
  outcome: AuditOutcome;
  createdAt: string;
}
