import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { makeId } from "@/shared/lib/id";
import {
  fetchAssistantRunHistory,
  mapAssistantRunToAuditEvent,
} from "../lib/assistant-runs-api";
import type { AuditCategory, AuditEvent, AuditOutcome } from "./types";

const AUDIT_STORAGE_KEY = "ai-assistant:audit-history:v1";
const MAX_AUDIT_EVENTS = 200;
const DEFAULT_SYNC_LIMIT = 50;

function hasEventChanged(prev: AuditEvent, next: AuditEvent): boolean {
  return (
    prev.title !== next.title ||
    prev.detail !== next.detail ||
    prev.outcome !== next.outcome ||
    prev.createdAt !== next.createdAt ||
    prev.category !== next.category ||
    prev.runId !== next.runId ||
    prev.run?.source !== next.run?.source ||
    prev.run?.stage !== next.run?.stage ||
    prev.run?.status !== next.run?.status
  );
}

function sortAndTrim(events: AuditEvent[]): AuditEvent[] {
  return events
    .slice()
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, MAX_AUDIT_EVENTS);
}

function mergeAuditEvents(
  existing: AuditEvent[],
  incoming: AuditEvent[],
): { events: AuditEvent[]; changed: boolean } {
  if (incoming.length === 0) return { events: existing, changed: false };

  const byId = new Map<string, AuditEvent>();
  for (const event of existing) {
    byId.set(event.id, event);
  }

  let changed = false;
  for (const event of incoming) {
    const prev = byId.get(event.id);
    if (!prev || hasEventChanged(prev, event)) {
      byId.set(event.id, event);
      changed = true;
    }
  }

  if (!changed) return { events: existing, changed: false };
  return { events: sortAndTrim(Array.from(byId.values())), changed: true };
}

interface AuditState {
  events: AuditEvent[];
  lastSyncedAt: string | null;
  isSyncing: boolean;
  syncError: string | null;
  log: (input: {
    category: AuditCategory;
    title: string;
    detail?: string;
    outcome?: AuditOutcome;
  }) => void;
  syncAssistantRuns: (limit?: number) => Promise<void>;
}

type PersistedAuditState = Pick<AuditState, "events" | "lastSyncedAt">;

export const useAuditStore = create<AuditState>()(
  persist(
    (set, get) => ({
      events: [],
      lastSyncedAt: null,
      isSyncing: false,
      syncError: null,
      log: ({ category, title, detail, outcome = "DONE" }) => {
        const event: AuditEvent = {
          id: makeId("audit"),
          category,
          title,
          detail,
          outcome,
          createdAt: new Date().toISOString(),
        };
        set((state) => ({ events: sortAndTrim([event, ...state.events]) }));
      },
      syncAssistantRuns: async (limit = DEFAULT_SYNC_LIMIT) => {
        if (get().isSyncing) return;
        set({ isSyncing: true, syncError: null });

        try {
          const runs = await fetchAssistantRunHistory(limit);
          const mapped = runs.map(mapAssistantRunToAuditEvent);
          const now = new Date().toISOString();

          set((state) => {
            const { events, changed } = mergeAuditEvents(state.events, mapped);
            return {
              events: changed ? events : state.events,
              lastSyncedAt: now,
              isSyncing: false,
              syncError: null,
            };
          });
        } catch {
          set({
            isSyncing: false,
            syncError: "Не удалось обновить журнал с сервера. Показаны сохранённые записи.",
          });
        }
      },
    }),
    {
      name: AUDIT_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (state): PersistedAuditState => ({
        events: state.events,
        lastSyncedAt: state.lastSyncedAt,
      }),
    },
  ),
);
