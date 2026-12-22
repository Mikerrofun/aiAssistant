export type BillingOperationKind = "VOICE" | "CONTENT" | "IDEAS" | "TOTAL";

export interface BillingOperation {
  id: string;
  kind: BillingOperationKind;
  title: string;
  subtitle: string;
  amount: number;
}

export function formatRubles(amount: number): string {
  const abs = Math.abs(amount).toLocaleString("ru-RU");
  if (amount < 0) return `−${abs} ₽`;
  return `${abs} ₽`;
}
