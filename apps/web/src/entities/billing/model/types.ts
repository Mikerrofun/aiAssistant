import type {
  AssistantRunSource,
  AssistantRunStage,
  AssistantRunStatus,
} from "@/entities/assistant-run/model/types";

export type AssistantStageKey =
  | "speechToText"
  | "validationRun"
  | "commandRouter"
  | "taskCreate";

export type AssistantCostBreakdown = Partial<Record<AssistantStageKey, number | null>>;

export const ASSISTANT_STAGE_ORDER: AssistantStageKey[] = [
  "speechToText",
  "validationRun",
  "commandRouter",
  "taskCreate",
];

export const ASSISTANT_STAGE_LABELS: Record<AssistantStageKey, string> = {
  speechToText: "Распознавание речи",
  validationRun: "Проверка текста",
  commandRouter: "Маршрутизация",
  taskCreate: "Подготовка задачи",
};

export interface BillingOperationApiItem {
  id: string;
  source: AssistantRunSource | null;
  stage: AssistantRunStage | null;
  status: AssistantRunStatus;
  text: string | null;
  error: string | null;
  costs: AssistantCostBreakdown;
  totalCostUsd: number;
  billedCostUsd: number;
  createdAt: string;
}

export interface BillingSnapshotApiResponse {
  balanceUsd: number;
  operations: BillingOperationApiItem[];
}

export interface BillingOperation {
  id: string;
  source: AssistantRunSource | null;
  stage: AssistantRunStage | null;
  status: AssistantRunStatus;
  title: string;
  detail?: string;
  costs: AssistantCostBreakdown;
  totalCostUsd: number;
  billedCostUsd: number;
  createdAt: string;
}

const usdFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount === 0) {
    return "$0.00";
  }

  const isNegative = amount < 0;
  const abs = Math.abs(amount);

  if (abs > 0 && abs < 0.0001) {
    return isNegative ? "−<$0.0001" : "<$0.0001";
  }

  const formatted = usdFormatter.format(abs);
  return isNegative ? `−${formatted}` : formatted;
}
