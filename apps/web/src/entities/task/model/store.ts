import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { Reminder } from "@/entities/reminder/model/types";
import type { SyncMeta } from "@/shared/api/workspace-meta";
import {
  createTaskApi,
  fetchTaskByIdApi,
  fetchTasksApi,
  fetchTasksMetaApi,
  setTaskStatusApi,
  updateTaskApi,
} from "../api/tasks-api";
import { TASKS_STORAGE_KEY, TASKS_SYNC_TTL_MS } from "./config";
import type { Task, TaskInput, TaskPriority, TaskStatus } from "./types";

function upsertTask(tasks: Task[], item: Task): Task[] {
  const index = tasks.findIndex((task) => task.id === item.id);
  if (index === -1) return [item, ...tasks];
  const next = tasks.slice();
  next[index] = { ...next[index], ...item };
  return next;
}

interface TaskState {
  tasks: Task[];
  syncMeta: SyncMeta;
  loading: boolean;
  loaded: boolean;
  error: string | null;
  syncTasks: (options?: { force?: boolean }) => Promise<void>;
  fetchTasks: (params?: { projectId?: string; includeArchivedProjects?: boolean }) => Promise<void>;
  fetchTaskById: (id: string) => Promise<Task | null>;
  mergeProjectTasks: (projectId: string, projectTasks: Task[]) => void;
  upsertCreatedTask: (task: Task) => void;
  setTaskReminders: (taskId: string, reminders: Reminder[]) => void;
  invalidateSyncMeta: () => void;
  toggleTask: (id: string) => Promise<Task | null>;
  createTask: (input: TaskInput) => Promise<Task>;
  updateTask: (id: string, input: TaskInput) => Promise<Task>;
  setTaskStatus: (id: string, status: TaskStatus) => Promise<Task>;
  setPriority: (id: string, priority: TaskPriority) => Promise<Task>;
}

type PersistedTaskState = Pick<TaskState, "tasks" | "syncMeta">;

export const useTaskStore = create<TaskState>()(
  persist(
    (set, get) => ({
      tasks: [],
      syncMeta: { etag: null, checkedAt: 0 },
      loading: false,
      loaded: false,
      error: null,

      syncTasks: async (options) => {
        const state = get();
        if (state.loading) return;

        const force = options?.force === true;
        const now = Date.now();
        if (
          !force &&
          state.syncMeta.etag !== null &&
          now - state.syncMeta.checkedAt < TASKS_SYNC_TTL_MS
        ) {
          return;
        }

        set({ loading: true, error: null });
        try {
          const meta = await fetchTasksMetaApi();
          const current = get();
          if (current.syncMeta.etag === meta.etag) {
            set({
              syncMeta: { etag: meta.etag, checkedAt: Date.now() },
              loading: false,
              loaded: true,
              error: null,
            });
            return;
          }

          const incoming = await fetchTasksApi();
          set({
            tasks: incoming,
            syncMeta: { etag: meta.etag, checkedAt: Date.now() },
            loading: false,
            loaded: true,
            error: null,
          });
        } catch (caught) {
          set({
            loading: false,
            error: caught instanceof Error ? caught.message : "Не удалось загрузить задачи",
          });
        }
      },

      fetchTasks: async (params) => {
        set({ loading: true, error: null });
        try {
          const incoming = await fetchTasksApi(params);
          if (params?.projectId) {
            set((state) => ({
              tasks: [
                ...state.tasks.filter((task) => task.projectId !== params.projectId),
                ...incoming,
              ],
              loading: false,
              loaded: true,
            }));
          } else {
            set({ tasks: incoming, loading: false, loaded: true, error: null });
          }
        } catch (caught) {
          set({
            loading: false,
            error: caught instanceof Error ? caught.message : "Не удалось загрузить задачи",
          });
        }
      },

      fetchTaskById: async (id) => {
        try {
          const task = await fetchTaskByIdApi(id);
          set((state) => ({ tasks: upsertTask(state.tasks, task) }));
          return task;
        } catch {
          return null;
        }
      },

      mergeProjectTasks: (projectId, projectTasks) => {
        set((state) => ({
          tasks: [
            ...state.tasks.filter((task) => task.projectId !== projectId),
            ...projectTasks,
          ],
        }));
      },

      upsertCreatedTask: (task) => {
        set((state) => ({
          tasks: upsertTask(state.tasks, task),
          syncMeta: { ...state.syncMeta, checkedAt: 0 },
        }));
      },

      setTaskReminders: (taskId, reminders) => {
        set((state) => ({
          tasks: state.tasks.map((task) =>
            task.id === taskId ? { ...task, reminders } : task,
          ),
        }));
      },

      invalidateSyncMeta: () => {
        set((state) => ({
          syncMeta: { ...state.syncMeta, checkedAt: 0 },
        }));
      },

      toggleTask: async (id) => {
        const existing = get().tasks.find((task) => task.id === id);
        if (!existing) return null;
        const nextStatus: TaskStatus = existing.status === "COMPLETED" ? "IN_PROGRESS" : "COMPLETED";
        const updated = await setTaskStatusApi(id, nextStatus);
        set((state) => ({
          tasks: upsertTask(state.tasks, updated),
          syncMeta: { ...state.syncMeta, checkedAt: 0 },
        }));
        return updated;
      },

      createTask: async (input) => {
        const created = await createTaskApi(input);
        set((state) => ({
          tasks: upsertTask(state.tasks, created),
          syncMeta: { ...state.syncMeta, checkedAt: 0 },
        }));
        return created;
      },

      updateTask: async (id, input) => {
        const updated = await updateTaskApi(id, input);
        set((state) => ({
          tasks: upsertTask(state.tasks, updated),
          syncMeta: { ...state.syncMeta, checkedAt: 0 },
        }));
        return updated;
      },

      setTaskStatus: async (id, status) => {
        const updated = await setTaskStatusApi(id, status);
        set((state) => ({
          tasks: upsertTask(state.tasks, updated),
          syncMeta: { ...state.syncMeta, checkedAt: 0 },
        }));
        return updated;
      },

      setPriority: async (id, priority) => {
        const updated = await updateTaskApi(id, { priority });
        set((state) => ({
          tasks: upsertTask(state.tasks, updated),
          syncMeta: { ...state.syncMeta, checkedAt: 0 },
        }));
        return updated;
      },
    }),
    {
      name: TASKS_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (state): PersistedTaskState => ({
        tasks: state.tasks,
        syncMeta: state.syncMeta,
      }),
    },
  ),
);
