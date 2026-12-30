import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { useTaskStore } from "@/entities/task/model/store";
import { cancelReminderApi, fetchRemindersApi, updateReminderApi } from "../api/reminders-api";
import { REMINDERS_STORAGE_KEY } from "./config";
import type { ReminderWithTask, UpdateReminderInput } from "./types";

interface ReminderState {
  reminders: ReminderWithTask[];
  lastSyncedAt: string | null;
  isSyncing: boolean;
  syncError: string | null;
  syncReminders: () => Promise<void>;
  updateReminder: (id: string, patch: UpdateReminderInput) => Promise<void>;
  cancelReminder: (id: string) => Promise<void>;
}

type PersistedReminderState = Pick<ReminderState, "reminders" | "lastSyncedAt">;

export const useReminderStore = create<ReminderState>()(
  persist(
    (set, get) => ({
      reminders: [],
      lastSyncedAt: null,
      isSyncing: false,
      syncError: null,

      // Refreshes only when explicitly called upon opening the Notifications -> Reminders tab.
      syncReminders: async () => {
        if (get().isSyncing) return;
        set({ isSyncing: true, syncError: null });

        try {
          const incoming = await fetchRemindersApi({ status: "PENDING" });
          set({
            reminders: incoming,
            lastSyncedAt: new Date().toISOString(),
            isSyncing: false,
            syncError: null,
          });
        } catch {
          set({
            isSyncing: false,
            syncError: "Не удалось обновить напоминания с сервера. Показаны сохранённые данные.",
          });
        }
      },

      updateReminder: async (id, patch) => {
        const updated = await updateReminderApi(id, patch);
        set((state) => ({
          reminders: state.reminders
            .map((item) => (item.id === id ? { ...item, ...updated } : item))
            .sort((a, b) => Date.parse(a.remindAt) - Date.parse(b.remindAt)),
        }));
        const taskStore = useTaskStore.getState();
        const task = taskStore.tasks.find((item) => item.id === updated.taskId);
        if (task) {
          const existing = task.reminders ?? [];
          const hasItem = existing.some((item) => item.id === updated.id);
          const nextReminders = (
            hasItem
              ? existing.map((item) => (item.id === updated.id ? updated : item))
              : [...existing, updated]
          ).sort((a, b) => Date.parse(a.remindAt) - Date.parse(b.remindAt));
          taskStore.setTaskReminders(updated.taskId, nextReminders);
        } else {
          taskStore.invalidateSyncMeta();
        }
      },

      cancelReminder: async (id) => {
        const cancelled = await cancelReminderApi(id);
        set((state) => ({
          reminders: state.reminders.filter((item) => item.id !== id),
        }));
        const taskStore = useTaskStore.getState();
        const task = taskStore.tasks.find((item) => item.id === cancelled.taskId);
        if (task) {
          taskStore.setTaskReminders(
            cancelled.taskId,
            (task.reminders ?? []).filter((item) => item.id !== id),
          );
        } else {
          taskStore.invalidateSyncMeta();
        }
      },
    }),
    {
      name: REMINDERS_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (state): PersistedReminderState => ({
        reminders: state.reminders,
        lastSyncedAt: state.lastSyncedAt,
      }),
    },
  ),
);
