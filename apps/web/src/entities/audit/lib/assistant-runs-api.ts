import { getApiBaseUrl } from "@/shared/api/base-url";
import type {
  AssistantRunHistoryItem,
  AssistantRunStage,
  AuditEvent,
  AuditOutcome,
} from "../model/types";

const MAX_DETAIL_LENGTH = 240;

const STAGE_LABELS: Record<AssistantRunStage, string> = {
  stt: "Распознавание речи",
  validation: "Проверка текста",
  routing: "Определение проекта и действия",
  proposing: "Подготовка задачи",
  saving: "Сохранение результата",
  done: "Завершено",
};

const ERROR_LABELS: Record<string, string> = {
  stt_failed: "Не удалось распознать аудио",
  empty_transcript: "Речь не распознана",
  empty_text: "Пустой текст после обработки",
  save_failed: "Не удалось сохранить результат",
  pipeline_failed: "Сбой обработки запуска",
  command_failed: "Не удалось разобрать команду",
  command_config_error: "Сервис команд не настроен",
  prompt_not_configured: "Промпт обработки не настроен",
};

function truncateDetail(value: string): string {
  const normalized = value.trim().replace(/\s+/g, " ");
  if (normalized.length <= MAX_DETAIL_LENGTH) return normalized;
  return `${normalized.slice(0, MAX_DETAIL_LENGTH - 1)}…`;
}

function resolveTitle(run: AssistantRunHistoryItem): string {
  const isText = run.source === "text";
  if (run.status === "FAILED") {
    return isText ? "Ошибка обработки текста" : "Ошибка обработки голоса";
  }
  if (run.status === "PROCESSING") {
    return isText ? "Обработка текста" : "Обработка голоса";
  }
  return isText ? "Текстовый ввод" : "Голосовой ввод";
}

function resolveOutcome(status: AssistantRunHistoryItem["status"]): AuditOutcome {
  if (status === "FAILED") return "ERROR";
  if (status === "PROCESSING") return "PROCESSING";
  return "DONE";
}

function resolveDetail(run: AssistantRunHistoryItem): string | undefined {
  if (run.status === "FAILED") {
    if (!run.error) return undefined;
    return ERROR_LABELS[run.error] ?? run.error;
  }
  if (run.status === "PROCESSING") {
    return run.stage ? STAGE_LABELS[run.stage] : undefined;
  }
  return run.text ? truncateDetail(run.text) : undefined;
}

export function mapAssistantRunToAuditEvent(run: AssistantRunHistoryItem): AuditEvent {
  return {
    id: `run:${run.id}`,
    runId: run.id,
    category: "VOICE",
    title: resolveTitle(run),
    detail: resolveDetail(run),
    outcome: resolveOutcome(run.status),
    createdAt: run.createdAt,
    run: {
      source: run.source,
      stage: run.stage,
      status: run.status,
    },
  };
}

export async function fetchAssistantRunHistory(limit = 50): Promise<AssistantRunHistoryItem[]> {
  const response = await fetch(`${getApiBaseUrl()}/api/assistant/runs/history?limit=${limit}`, {
    headers: { Accept: "application/json" },
  });

  if (!response.ok) {
    throw new Error("assistant_run_history_unavailable");
  }

  const body = (await response.json()) as { runs?: AssistantRunHistoryItem[] };
  return Array.isArray(body.runs) ? body.runs : [];
}
