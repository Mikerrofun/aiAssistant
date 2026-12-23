import { create } from "zustand";
import { makeId } from "@/shared/lib/id";
import type { Task, TaskInput, TaskPriority, TaskStatus } from "./types";

interface TaskState {
  tasks: Task[];
  toggleTask: (id: string) => void;
  createTask: (input: TaskInput) => string;
  updateTask: (id: string, input: TaskInput) => void;
  setTaskStatus: (id: string, status: TaskStatus) => void;
  setPriority: (id: string, priority: TaskPriority) => void;
}

export const useTaskStore = create<TaskState>((set) => ({
  tasks: [],
  toggleTask: (id) => {
    set((state) => ({
      tasks: state.tasks.map((task) => {
        if (task.id !== id) return task;
        const now = new Date().toISOString();
        if (task.status === "COMPLETED") {
          return { ...task, status: "IN_PROGRESS", completedAt: null, updatedAt: now };
        }
        return { ...task, status: "COMPLETED", completedAt: now, updatedAt: now };
      }),
    }));
  },
  createTask: (input) => {
    const id = makeId("task");
    const now = new Date().toISOString();
    const task: Task = {
      id,
      title: input.title.trim(),
      description: input.description?.trim() ?? "",
      projectId: input.projectId,
      dueDate: input.dueDate,
      dueTime: input.dueTime || null,
      dateApproximate: Boolean(input.dateApproximate),
      priority: input.priority,
      status: input.status,
      reminder: input.reminder,
      reminderTime: input.reminder === "CUSTOM" ? input.reminderTime || null : null,
      completedAt: input.status === "COMPLETED" ? now : null,
      createdAt: now,
      updatedAt: now,
    };
    set((state) => ({ tasks: [task, ...state.tasks] }));
    return id;
  },
  updateTask: (id, input) => {
    const now = new Date().toISOString();
    set((state) => ({
      tasks: state.tasks.map((task) =>
        task.id === id
          ? {
              ...task,
              title: input.title.trim(),
              description: input.description?.trim() ?? "",
              projectId: input.projectId,
              dueDate: input.dueDate,
              dueTime: input.dueTime || null,
              dateApproximate: Boolean(input.dateApproximate),
              priority: input.priority,
              status: input.status,
              reminder: input.reminder,
              reminderTime: input.reminder === "CUSTOM" ? input.reminderTime || null : null,
              completedAt:
                input.status === "COMPLETED" ? (task.completedAt ?? now) : null,
              updatedAt: now,
            }
          : task,
      ),
    }));
  },
  setTaskStatus: (id, status) => {
    const now = new Date().toISOString();
    set((state) => ({
      tasks: state.tasks.map((task) =>
        task.id === id
          ? {
              ...task,
              status,
              completedAt: status === "COMPLETED" ? (task.completedAt ?? now) : null,
              updatedAt: now,
            }
          : task,
      ),
    }));
  },
  setPriority: (id, priority) => {
    set((state) => ({
      tasks: state.tasks.map((task) =>
        task.id === id ? { ...task, priority, updatedAt: new Date().toISOString() } : task,
      ),
    }));
  },
}));
