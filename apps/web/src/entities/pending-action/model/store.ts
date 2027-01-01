import { create } from "zustand";
import {
  cancelPendingActionApi,
  confirmPendingActionApi,
  fetchPendingActionsApi,
  patchPendingActionApi,
} from "../api/pending-actions-api";
import type {
  ConfirmPendingActionResponse,
  PatchPendingActionInput,
  PendingAction,
} from "./types";

export interface ConfirmedTaskNotice {
  pendingActionId: string;
  kind?: "task" | "reminder";
  replaced?: boolean;
  taskId: string;
  title: string;
  projectId: string | null;
  projectName: string | null;
}

interface PendingActionState {
  items: PendingAction[];
  dismissedIds: string[];
  busyIds: Record<string, boolean>;
  confirmedNotices: ConfirmedTaskNotice[];
  loading: boolean;
  error: string | null;
  fetchPendingActions: (options?: { includeExpired?: boolean }) => Promise<void>;
  patchPendingAction: (id: string, patch: PatchPendingActionInput) => Promise<PendingAction>;
  confirmPendingAction: (id: string) => Promise<ConfirmPendingActionResponse>;
  cancelPendingAction: (id: string) => Promise<void>;
  dismissExpired: (id: string) => void;
  dismissConfirmedNotice: (pendingActionId: string) => void;
}

export const usePendingActionStore = create<PendingActionState>((set, get) => ({
  items: [],
  dismissedIds: [],
  busyIds: {},
  confirmedNotices: [],
  loading: false,
  error: null,

  fetchPendingActions: async (options) => {
    set({ loading: true, error: null });
    try {
      const items = await fetchPendingActionsApi({
        includeExpired: options?.includeExpired ?? true,
      });
      set({ items, loading: false, error: null });
    } catch (caught) {
      set({
        loading: false,
        error:
          caught instanceof Error
            ? caught.message
            : "Не удалось загрузить действия на подтверждение",
      });
    }
  },

  patchPendingAction: async (id, patch) => {
    if (get().busyIds[id]) {
      const existing = get().items.find((item) => item.id === id);
      if (existing) return existing;
    }
    set((state) => ({ busyIds: { ...state.busyIds, [id]: true } }));
    try {
      const updated = await patchPendingActionApi(id, patch);
      set((state) => ({
        items: state.items.map((item) => (item.id === id ? updated : item)),
      }));
      return updated;
    } finally {
      set((state) => {
        const nextBusy = { ...state.busyIds };
        delete nextBusy[id];
        return { busyIds: nextBusy };
      });
    }
  },

  confirmPendingAction: async (id) => {
    set((state) => ({ busyIds: { ...state.busyIds, [id]: true } }));
    try {
      const response = await confirmPendingActionApi(id);
      const action = response.pendingAction;
      const task = response.createdEntity;
      const createdReminder = response.createdReminder ?? null;
      let notice: ConfirmedTaskNotice | null = null;

      if (task) {
        const payload = action.payload;
        notice = {
          pendingActionId: id,
          kind: "task",
          taskId: task.id,
          title: task.title,
          projectId: task.projectId,
          projectName: payload.parentProjectName
            ? `${payload.parentProjectName} · ${payload.projectName ?? ""}`
            : payload.projectName,
        };
      } else if (createdReminder) {
        const payload = action.payload;
        notice = {
          pendingActionId: id,
          kind: "reminder",
          replaced: Boolean(createdReminder.replacedReminderId),
          taskId: createdReminder.taskId,
          title: createdReminder.taskTitle,
          projectId: payload.projectId,
          projectName: payload.parentProjectName
            ? `${payload.parentProjectName} · ${payload.projectName ?? ""}`
            : payload.projectName,
        };
      }

      set((state) => ({
        items: state.items.filter((item) => item.id !== id),
        confirmedNotices: notice
          ? [
              notice,
              ...state.confirmedNotices.filter((n) => n.pendingActionId !== id),
            ]
          : state.confirmedNotices,
      }));
      return response;
    } finally {
      set((state) => {
        const nextBusy = { ...state.busyIds };
        delete nextBusy[id];
        return { busyIds: nextBusy };
      });
    }
  },

  cancelPendingAction: async (id) => {
    set((state) => ({ busyIds: { ...state.busyIds, [id]: true } }));
    try {
      await cancelPendingActionApi(id);
      set((state) => ({
        items: state.items.filter((item) => item.id !== id),
      }));
    } finally {
      set((state) => {
        const nextBusy = { ...state.busyIds };
        delete nextBusy[id];
        return { busyIds: nextBusy };
      });
    }
  },

  dismissExpired: (id) => {
    set((state) => ({
      dismissedIds: state.dismissedIds.includes(id)
        ? state.dismissedIds
        : [...state.dismissedIds, id],
      items: state.items.filter((item) => item.id !== id),
    }));
  },

  dismissConfirmedNotice: (pendingActionId) => {
    set((state) => ({
      confirmedNotices: state.confirmedNotices.filter(
        (notice) => notice.pendingActionId !== pendingActionId,
      ),
    }));
  },
}));
