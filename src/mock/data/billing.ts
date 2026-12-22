import type { BillingOperation } from "@/entities/billing/model/types";

export const MOCK_BALANCE = 430;

export const MOCK_BILLING_OPERATIONS: BillingOperation[] = [
  {
    id: "billing-1",
    kind: "VOICE",
    title: "Транскрибация голосовых",
    subtitle: "12 минут записи",
    amount: -36,
  },
  {
    id: "billing-2",
    kind: "CONTENT",
    title: "Генерация публикаций",
    subtitle: "2 черновика с обложками",
    amount: -24,
  },
  {
    id: "billing-3",
    kind: "IDEAS",
    title: "Подборки идей",
    subtitle: "4 подборки",
    amount: 0,
  },
  {
    id: "billing-4",
    kind: "TOTAL",
    title: "Итого за неделю",
    subtitle: "Списания по операциям",
    amount: -60,
  },
];
