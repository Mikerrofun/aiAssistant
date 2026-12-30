import { assistantRunsRepository } from "@/entities/assistant-run/api/assistant-runs.repository";
import type { AssistantRunHistoryItem } from "@/entities/assistant-run/model/types";
import { pendingActionsRepository } from "@/entities/pending-action/api/pending-actions.repository";
import { getDb } from "@/shared/db/client";
import { AppError } from "@/shared/lib/errors";
import { getMainAssistantOrThrow } from "@/features/assistant/assistant-run/model/process-run";
import type { AcceptedRun } from "./types";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listDoneRuns(limit: number): Promise<AcceptedRun[]> {
  const assistant = await getMainAssistantOrThrow();
  try {
    return await assistantRunsRepository.listDone(assistant.id, limit);
  } catch {
    throw new AppError("service_unavailable", 503, "Сервис временно недоступен");
  }
}

export async function getDoneRun(id: string): Promise<AcceptedRun> {
  if (!UUID_REGEX.test(id)) {
    throw new AppError("run_not_found", 404, "Транскрипт не найден");
  }
  const assistant = await getMainAssistantOrThrow();
  let run: AcceptedRun | null;
  try {
    run = await assistantRunsRepository.getDoneById(assistant.id, id);
  } catch {
    throw new AppError("service_unavailable", 503, "Сервис временно недоступен");
  }
  if (!run) {
    throw new AppError("run_not_found", 404, "Транскрипт не найден");
  }
  return run;
}

export async function listRunHistory(limit: number): Promise<AssistantRunHistoryItem[]> {
  const assistant = await getMainAssistantOrThrow();
  try {
    return await assistantRunsRepository.listHistory(assistant.id, limit);
  } catch {
    throw new AppError("service_unavailable", 503, "Сервис временно недоступен");
  }
}

export async function getRunHistoryById(id: string): Promise<AssistantRunHistoryItem> {
  if (!UUID_REGEX.test(id)) {
    throw new AppError("run_not_found", 404, "Запуск не найден");
  }
  const assistant = await getMainAssistantOrThrow();
  let run: AssistantRunHistoryItem | null;
  try {
    run = await assistantRunsRepository.getHistoryById(assistant.id, id);
  } catch {
    throw new AppError("service_unavailable", 503, "Сервис временно недоступен");
  }
  if (!run) {
    throw new AppError("run_not_found", 404, "Запуск не найден");
  }
  let pendingActionId: string | null = null;
  if (run.status === "DONE") {
    try {
      const pending = await pendingActionsRepository.findByRunId(getDb(), run.id);
      pendingActionId = pending?.id ?? null;
    } catch {
      pendingActionId = null;
    }
  }
  return { ...run, pendingActionId };
}
