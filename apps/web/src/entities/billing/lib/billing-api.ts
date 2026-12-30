import { RUN_ERROR_LABELS } from "@/entities/assistant-run/model/types";
import { apiRequest } from "@/shared/api/http";
import type {
  BillingOperation,
  BillingOperationApiItem,
  BillingSnapshotApiResponse,
} from "../model/types";

const MAX_DETAIL_LENGTH = 120;

function truncateDetail(value: string): string {
  const normalized = value.trim().replace(/\s+/g, " ");
  if (normalized.length <= MAX_DETAIL_LENGTH) return normalized;
  return `${normalized.slice(0, MAX_DETAIL_LENGTH - 1)}…`;
}

function resolveTitle(item: BillingOperationApiItem): string {
  const isText = item.source === "text";
  if (item.status === "FAILED") {
    return isText ? "Ошибка обработки текста" : "Ошибка обработки голоса";
  }
  return isText ? "Текстовый ввод" : "Голосовой ввод";
}

function resolveDetail(item: BillingOperationApiItem): string | undefined {
  if (item.status === "FAILED") {
    if (!item.error) return undefined;
    return RUN_ERROR_LABELS[item.error] ?? item.error;
  }
  return item.text ? truncateDetail(item.text) : undefined;
}

export function mapBillingRunToOperation(item: BillingOperationApiItem): BillingOperation {
  return {
    id: item.id,
    source: item.source,
    stage: item.stage,
    status: item.status,
    title: resolveTitle(item),
    detail: resolveDetail(item),
    costs: item.costs ?? {},
    totalCostUsd: Number.isFinite(item.totalCostUsd) ? item.totalCostUsd : 0,
    billedCostUsd: Number.isFinite(item.billedCostUsd) ? item.billedCostUsd : 0,
    createdAt: item.createdAt,
  };
}

export async function fetchBillingSnapshot(limit = 50): Promise<BillingSnapshotApiResponse> {
  const data = await apiRequest<BillingSnapshotApiResponse>(`/api/billing?limit=${limit}`);
  return {
    balanceUsd: typeof data?.balanceUsd === "number" && Number.isFinite(data.balanceUsd)
      ? data.balanceUsd
      : 0,
    operations: Array.isArray(data?.operations) ? data.operations : [],
  };
}
