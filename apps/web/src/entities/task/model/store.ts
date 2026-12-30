import { create } from "zustand";
import {
  createTaskApi,
  fetchTaskByIdApi,
  fetchTasksApi,
  setTaskStatusApi,
  updateTaskApi,
} from "../api/tasks-api";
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
  loading: boolean;
  loaded: boolean;
  error: string | null;
  fetchTasks: (params?: { projectId?: string; includeArchivedProjects?: boolean }) => Promise<void>;
  fetchTaskById: (id: string) => Promise<Task | null>;
  mergeProjectTasks: (projectId: string, projectTasks: Task[]) => void;
  toggleTask: (id: string) => Promise<Task | null>;
  createTask: (input: TaskInput) => Promise<Task>;
  updateTask: (id: string, input: TaskInput) => Promise<Task>;
  setTaskStatus: (id: string, status: TaskStatus) => Promise<Task>;
  setPriority: (id: string, priority: TaskPriority) => Promise<Task>;
}

export const useTaskStore = create<TaskState>((set, get) => ({
  tasks: [],
  loading: false,
  loaded: false,
  error: null,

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

  toggleTask: async (id) => {
    const existing = get().tasks.find((task) => task.id === id);
    if (!existing) return null;
    const nextStatus: TaskStatus = existing.status === "COMPLETED" ? "IN_PROGRESS" : "COMPLETED";
    const updated = await setTaskStatusApi(id, nextStatus);
    set((state) => ({ tasks: upsertTask(state.tasks, updated) }));
    return updated;
  },

  createTask: async (input) => {
    const created = await createTaskApi(input);
    set((state) => ({ tasks: upsertTask(state.tasks, created) }));
    return created;
  },

  updateTask: async (id, input) => {
    const updated = await updateTaskApi(id, input);
    set((state) => ({ tasks: upsertTask(state.tasks, updated) }));
    return updated;
  },

  setTaskStatus: async (id, status) => {
    const updated = await setTaskStatusApi(id, status);
    set((state) => ({ tasks: upsertTask(state.tasks, updated) }));
    return updated;
  },

  setPriority: async (id, priority) => {
    const updated = await updateTaskApi(id, { priority });
    set((state) => ({ tasks: upsertTask(state.tasks, updated) }));
    return updated;
  },
}));
