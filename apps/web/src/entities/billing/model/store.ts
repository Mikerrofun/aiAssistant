import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { fetchBillingSnapshot, mapBillingRunToOperation } from "../lib/billing-api";
import type { AssistantCostBreakdown, BillingOperation } from "./types";

const BILLING_STORAGE_KEY = "ai-assistant:billing:v1";
const MAX_BILLING_OPERATIONS = 200;
const DEFAULT_SYNC_LIMIT = 50;

function costsEqual(prev: AssistantCostBreakdown, next: AssistantCostBreakdown): boolean {
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]) as Set<keyof AssistantCostBreakdown>;
  for (const key of keys) {
    if ((prev[key] ?? null) !== (next[key] ?? null)) return false;
  }
  return true;
}

function hasOperationChanged(prev: BillingOperation, next: BillingOperation): boolean {
  return (
    prev.title !== next.title ||
    prev.detail !== next.detail ||
    prev.status !== next.status ||
    prev.stage !== next.stage ||
    prev.source !== next.source ||
    prev.totalCostUsd !== next.totalCostUsd ||
    prev.billedCostUsd !== next.billedCostUsd ||
    prev.createdAt !== next.createdAt ||
    !costsEqual(prev.costs, next.costs)
  );
}

function sortAndTrim(operations: BillingOperation[]): BillingOperation[] {
  return operations
    .slice()
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, MAX_BILLING_OPERATIONS);
}

function mergeOperations(
  existing: BillingOperation[],
  incoming: BillingOperation[],
): { operations: BillingOperation[]; changed: boolean } {
  if (incoming.length === 0) return { operations: existing, changed: false };

  const byId = new Map<string, BillingOperation>();
  for (const operation of existing) {
    byId.set(operation.id, operation);
  }

  let changed = false;
  for (const operation of incoming) {
    const prev = byId.get(operation.id);
    if (!prev || hasOperationChanged(prev, operation)) {
      byId.set(operation.id, operation);
      changed = true;
    }
  }

  if (!changed) return { operations: existing, changed: false };
  return { operations: sortAndTrim(Array.from(byId.values())), changed: true };
}

interface BillingState {
  balanceUsd: number;
  operations: BillingOperation[];
  lastSyncedAt: string | null;
  isSyncing: boolean;
  syncError: string | null;
  syncBilling: (limit?: number) => Promise<void>;
}

type PersistedBillingState = Pick<BillingState, "balanceUsd" | "operations" | "lastSyncedAt">;

export const useBillingStore = create<BillingState>()(
  persist(
    (set, get) => ({
      balanceUsd: 0,
      operations: [],
      lastSyncedAt: null,
      isSyncing: false,
      syncError: null,
      syncBilling: async (limit = DEFAULT_SYNC_LIMIT) => {
        if (get().isSyncing) return;
        set({ isSyncing: true, syncError: null });

        try {
          const snapshot = await fetchBillingSnapshot(limit);
          const mapped = snapshot.operations.map(mapBillingRunToOperation);
          const now = new Date().toISOString();

          set((state) => {
            const { operations, changed } = mergeOperations(state.operations, mapped);
            return {
              balanceUsd: snapshot.balanceUsd,
              operations: changed ? operations : state.operations,
              lastSyncedAt: now,
              isSyncing: false,
              syncError: null,
            };
          });
        } catch {
          set({
            isSyncing: false,
            syncError: "Не удалось обновить баланс с сервера. Показаны сохранённые данные.",
          });
        }
      },
    }),
    {
      name: BILLING_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (state): PersistedBillingState => ({
        balanceUsd: state.balanceUsd,
        operations: state.operations,
        lastSyncedAt: state.lastSyncedAt,
      }),
    },
  ),
);
