import type { AssistantCostBreakdown } from "@/features/assistant/models/types";

const SCALE = 1_000_000;

export function roundUsd6(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * SCALE) / SCALE;
}

export function sumCostBreakdownUsd(costs: AssistantCostBreakdown | null | undefined): number {
  if (!costs) return 0;
  let total = 0;
  for (const value of Object.values(costs)) {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      total += value;
    }
  }
  return roundUsd6(total);
}

export function parseNumericUsd(value: string | number | null | undefined): number {
  if (typeof value === "number") return roundUsd6(value);
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? roundUsd6(parsed) : 0;
  }
  return 0;
}

export function toUsdNumericString(value: number): string {
  return roundUsd6(value).toFixed(6);
}
