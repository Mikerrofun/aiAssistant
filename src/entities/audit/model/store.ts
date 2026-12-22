import { create } from "zustand";
import { isoMinutesAgo } from "@/shared/lib/date";
import type { AuditCategory, AuditEvent, AuditOutcome } from "./types";

function createSeedEvents(): AuditEvent[] {
  return [
    {
      id: "audit-1",
      category: "VOICE",
      title: "Голосовая диктовка распознана",
      detail: "2 задачи · проект «Impact комитет» предложен автоматически",
      outcome: "DONE",
      createdAt: isoMinutesAgo(18),
    },
    {
      id: "audit-2",
      category: "CONTENT",
      title: "Сгенерирован черновик поста",
      detail: "«Созидательный капитал: как бизнес становится соавтором перемен»",
      outcome: "DONE",
      createdAt: isoMinutesAgo(35),
    },
    {
      id: "audit-3",
      category: "TASK",
      title: "Изменён срок задачи",
      detail: "«Проверить заявки в реестр Impact-компаний» → завтра, 10:00",
      outcome: "DONE",
      createdAt: isoMinutesAgo(65),
    },
    {
      id: "audit-4",
      category: "PROJECT",
      title: "Добавлена договорённость в проект",
      detail: "«Экстракт» · Сдача медиаплана ЭДАС",
      outcome: "DONE",
      createdAt: isoMinutesAgo(120),
    },
    {
      id: "audit-5",
      category: "CONTENT",
      title: "Идея отложена на 7 дней",
      detail: "«Истории участников: почему они приходят в движение»",
      outcome: "DONE",
      createdAt: isoMinutesAgo(240),
    },
    {
      id: "audit-6",
      category: "CONTENT",
      title: "Генерация изображения не удалась",
      detail: "Повторная попытка выполнена автоматически",
      outcome: "ERROR",
      createdAt: isoMinutesAgo(260),
    },
    {
      id: "audit-7",
      category: "TASK",
      title: "Создание задачи отменено",
      detail: "«Позвонить подрядчику» — отменено пользователем",
      outcome: "CANCELLED",
      createdAt: isoMinutesAgo(300),
    },
    {
      id: "audit-8",
      category: "TASK",
      title: "Задача отмечена выполненной",
      detail: "«Отправить коммерческое предложение ЭДАС»",
      outcome: "DONE",
      createdAt: isoMinutesAgo(1440 + 60),
    },
    {
      id: "audit-9",
      category: "SETTINGS",
      title: "Изменены настройки уведомлений",
      detail: "Утренняя сводка — 08:30",
      outcome: "DONE",
      createdAt: isoMinutesAgo(2880),
    },
  ];
}

interface AuditState {
  events: AuditEvent[];
  log: (input: { category: AuditCategory; title: string; detail?: string; outcome?: AuditOutcome }) => void;
}

export const useAuditStore = create<AuditState>((set) => ({
  events: createSeedEvents(),
  log: ({ category, title, detail, outcome = "DONE" }) => {
    const event: AuditEvent = {
      id: `audit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      category,
      title,
      detail,
      outcome,
      createdAt: new Date().toISOString(),
    };
    set((state) => ({ events: [event, ...state.events] }));
  },
}));
