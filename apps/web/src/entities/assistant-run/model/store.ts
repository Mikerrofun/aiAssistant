import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { useAuditStore } from "@/entities/audit/model/store";
import { useBillingStore } from "@/entities/billing/model/store";
import { getApiBaseUrl } from "@/shared/api/base-url";
import type { AssistantRunHistoryItem } from "./types";

const AGENT_RUNS_STORAGE_KEY = "ai-assistant:agent-runs:v1";

let activePoll: Promise<void> | null = null;
let cancelRecordingHandler: (() => void) | null = null;

export function registerCancelRecordingHandler(handler: (() => void) | null): void {
  cancelRecordingHandler = handler;
}

export function runCancelRecordingHandler(): void {
  cancelRecordingHandler?.();
}

function sortRuns(runs: AssistantRunHistoryItem[]): AssistantRunHistoryItem[] {
  return runs.slice().sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

function upsertRun(
  runs: AssistantRunHistoryItem[],
  item: AssistantRunHistoryItem,
): AssistantRunHistoryItem[] {
  const index = runs.findIndex((run) => run.id === item.id);
  if (index === -1) return sortRuns([item, ...runs]);
  const next = runs.slice();
  next[index] = item;
  return sortRuns(next);
}

interface AssistantRunState {
  runs: AssistantRunHistoryItem[];
  hasUnread: boolean;
  isAgentActive: boolean;
  isRecording: boolean;
  pendingNavigationHref: string | null;
  addQueuedRun: (run: AssistantRunHistoryItem) => void;
  dismissRun: (id: string) => void;
  dismissFinishedRuns: () => void;
  pollProcessingRuns: () => Promise<void>;
  syncActiveOnBoot: () => Promise<void>;
  loadRunById: (id: string) => Promise<void>;
  setAgentActive: (active: boolean) => void;
  setRecordingActive: (active: boolean) => void;
  requestNavigation: (href: string) => boolean;
  clearPendingNavigation: () => void;
}

type PersistedAssistantRunState = Pick<AssistantRunState, "runs" | "hasUnread">;

export const useAssistantRunStore = create<AssistantRunState>()(
  persist(
    (set, get) => ({
      runs: [],
      hasUnread: false,
      isAgentActive: false,
      isRecording: false,
      pendingNavigationHref: null,

      addQueuedRun: (run) => {
        set((state) => ({
          runs: upsertRun(state.runs, run),
        }));
      },

      dismissRun: (id) => {
        set((state) => ({
          runs: state.runs.filter((run) => run.id !== id),
        }));
      },

      dismissFinishedRuns: () => {
        set((state) => ({
          runs: state.runs.filter((run) => run.status === "PROCESSING"),
        }));
      },

      pollProcessingRuns: async () => {
        if (activePoll) return activePoll;
        const processingIds = get()
          .runs.filter((run) => run.status === "PROCESSING")
          .map((run) => run.id);
        if (processingIds.length === 0) return;

        activePoll = (async () => {
          try {
            const results = await Promise.allSettled(
              processingIds.map(async (id) => {
                const response = await fetch(
                  `${getApiBaseUrl()}/api/assistant/runs/${encodeURIComponent(id)}`,
                  { headers: { Accept: "application/json" } },
                );
                if (!response.ok) return null;
                const body = (await response.json()) as { run?: AssistantRunHistoryItem };
                return body.run ?? null;
              }),
            );

            let finishedAny = false;
            set((state) => {
              let runs = state.runs;
              let finishedUnread = false;

              for (const result of results) {
                if (result.status !== "fulfilled" || !result.value) continue;
                const updated = result.value;
                const prev = runs.find((run) => run.id === updated.id);
                if (!prev) continue; // User already dismissed it.

                if (prev.status === "PROCESSING" && updated.status !== "PROCESSING") {
                  finishedAny = true;
                  if (!state.isAgentActive) {
                    finishedUnread = true;
                  }
                }
                runs = upsertRun(runs, updated);
              }

              return {
                runs,
                hasUnread: state.isAgentActive ? false : state.hasUnread || finishedUnread,
              };
            });

            if (finishedAny) {
              void useBillingStore.getState().syncBilling();
              void useAuditStore.getState().syncAssistantRuns();
            }
          } finally {
            activePoll = null;
          }
        })();

        return activePoll;
      },

      syncActiveOnBoot: async () => {
        const currentProcessing = get().runs.some((run) => run.status === "PROCESSING");
        if (currentProcessing) {
          await get().pollProcessingRuns();
        }

        // One-time check on full page load so PROCESSING runs survive even if localStorage was cleared.
        // Never pulls historical DONE/FAILED runs into the Agent tab.
        try {
          const response = await fetch(`${getApiBaseUrl()}/api/assistant/runs/history?limit=20`, {
            headers: { Accept: "application/json" },
          });
          if (!response.ok) return;
          const body = (await response.json()) as { runs?: AssistantRunHistoryItem[] };
          const incoming = Array.isArray(body.runs) ? body.runs : [];

          let finishedAny = false;
          set((state) => {
            let runs = state.runs;
            let finishedUnread = false;

            for (const item of incoming) {
              const existing = runs.find((run) => run.id === item.id);
              if (existing) {
                if (existing.status === "PROCESSING" && item.status !== "PROCESSING") {
                  finishedAny = true;
                  if (!state.isAgentActive) finishedUnread = true;
                }
                if (existing.status === "PROCESSING") {
                  runs = upsertRun(runs, item);
                }
              } else if (item.status === "PROCESSING") {
                runs = upsertRun(runs, item);
              }
            }

            return {
              runs,
              hasUnread: state.isAgentActive ? false : state.hasUnread || finishedUnread,
            };
          });

          if (finishedAny) {
            void useBillingStore.getState().syncBilling();
            void useAuditStore.getState().syncAssistantRuns();
          }
        } catch {
          // Offline or API unavailable — keep persisted localStorage results as is.
        }
      },

      loadRunById: async (id) => {
        if (get().runs.some((run) => run.id === id)) return;
        try {
          const response = await fetch(
            `${getApiBaseUrl()}/api/assistant/runs/${encodeURIComponent(id)}`,
            { headers: { Accept: "application/json" } },
          );
          if (!response.ok) return;
          const body = (await response.json()) as { run?: AssistantRunHistoryItem };
          if (!body.run) return;
          const loaded = body.run;
          set((state) => ({
            runs: upsertRun(state.runs, loaded),
          }));
        } catch {
          // Ignore network errors for explicit deep link lookup.
        }
      },

      setAgentActive: (active) => {
        set((state) => ({
          isAgentActive: active,
          hasUnread: active ? false : state.hasUnread,
        }));
      },

      setRecordingActive: (active) => set({ isRecording: active }),

      requestNavigation: (href) => {
        if (!get().isRecording) return true;
        set({ pendingNavigationHref: href });
        return false;
      },

      clearPendingNavigation: () => set({ pendingNavigationHref: null }),
    }),
    {
      name: AGENT_RUNS_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (state): PersistedAssistantRunState => ({
        runs: state.runs,
        hasUnread: state.hasUnread,
      }),
    },
  ),
);

export function hasProcessingRuns(runs: AssistantRunHistoryItem[]): boolean {
  return runs.some((run) => run.status === "PROCESSING");
}
