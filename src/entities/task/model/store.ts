import { create } from "zustand";
import { getTodayKey, isoMinutesAgo, shiftDateKey } from "@/shared/lib/date";
import type { Task, TaskInput, TaskPriority, TaskStatus, VoiceDraftTask } from "./types";

const BASE_DAY = getTodayKey();

function createSeedTasks(): Task[] {
  const base = {
    description: "",
    dateApproximate: false,
    createdAt: isoMinutesAgo(60 * 24 * 3),
    updatedAt: isoMinutesAgo(60 * 5),
    completedAt: null as string | null,
    reminderTime: null as string | null,
  };

  return [
    {
      ...base,
      id: "task-1",
      title: "Подготовить тезисы к Ассамблее народов мира",
      projectId: "impact",
      dueDate: BASE_DAY,
      dueTime: "14:00",
      priority: "URGENT",
      status: "IN_PROGRESS",
      reminder: "CUSTOM",
      reminderTime: "13:30",
    },
    {
      ...base,
      id: "task-2",
      title: "Созвон с партнёрами по движению",
      projectId: "zdorovye",
      dueDate: BASE_DAY,
      dueTime: "11:00",
      priority: "NORMAL",
      status: "IN_PROGRESS",
      reminder: "NONE",
    },
    {
      ...base,
      id: "task-3",
      title: "Согласовать смету ремонта кухни",
      projectId: "remont",
      dueDate: BASE_DAY,
      dueTime: "19:00",
      priority: "NORMAL",
      status: "IN_PROGRESS",
      reminder: "DAY_BEFORE",
    },
    {
      ...base,
      id: "task-4",
      title: "Отправить медиаплан клиенту",
      projectId: "ekstrakt",
      dueDate: BASE_DAY,
      dueTime: null,
      priority: "NORMAL",
      status: "IN_PROGRESS",
      reminder: "NONE",
    },
    {
      ...base,
      id: "task-5",
      title: "Проверить заявки в реестр Impact-компаний",
      projectId: "impact",
      dueDate: shiftDateKey(BASE_DAY, 1),
      dueTime: "10:00",
      priority: "NORMAL",
      status: "IN_PROGRESS",
      reminder: "DAY_BEFORE",
    },
    {
      ...base,
      id: "task-6",
      title: "Обновить концепцию движения",
      projectId: "zdorovye",
      dueDate: shiftDateKey(BASE_DAY, 1),
      dueTime: null,
      priority: "NORMAL",
      status: "IN_PROGRESS",
      reminder: "NONE",
    },
    {
      ...base,
      id: "task-7",
      title: "Заказать плитку для ванной",
      projectId: "remont",
      dueDate: shiftDateKey(BASE_DAY, 1),
      dueTime: "12:00",
      priority: "NORMAL",
      status: "IN_PROGRESS",
      reminder: "DAY_BEFORE",
    },
    {
      ...base,
      id: "task-8",
      title: "Собрать правки по брендбуку",
      projectId: "ekstrakt",
      dueDate: shiftDateKey(BASE_DAY, -1),
      dueTime: null,
      priority: "URGENT",
      status: "IN_PROGRESS",
      reminder: "DAY_BEFORE",
    },
    {
      ...base,
      id: "task-9",
      title: "Согласовать список экспертов премии «ПЕРВЫЙ»",
      projectId: "impact",
      dueDate: shiftDateKey(BASE_DAY, 3),
      dueTime: "16:00",
      priority: "NORMAL",
      status: "IN_PROGRESS",
      reminder: "DAY_BEFORE",
    },
    {
      ...base,
      id: "task-10",
      title: "Подготовить план чтения на месяц",
      projectId: "self",
      dueDate: shiftDateKey(BASE_DAY, 2),
      dueTime: null,
      priority: "NORMAL",
      status: "IN_PROGRESS",
      reminder: "NONE",
    },
    {
      ...base,
      id: "task-11",
      title: "Утвердить план работы комитета на месяц",
      projectId: "impact",
      dueDate: shiftDateKey(BASE_DAY, -1),
      dueTime: null,
      priority: "NORMAL",
      status: "COMPLETED",
      reminder: "NONE",
      completedAt: isoMinutesAgo(1440 + 300),
    },
    {
      ...base,
      id: "task-12",
      title: "Отправить коммерческое предложение ЭДАС",
      projectId: "ekstrakt",
      dueDate: shiftDateKey(BASE_DAY, -2),
      dueTime: "15:00",
      priority: "NORMAL",
      status: "COMPLETED",
      reminder: "NONE",
      completedAt: isoMinutesAgo(1440 + 60),
    },
  ];
}

function createVoiceDraft(): VoiceDraftTask[] {
  return [
    {
      id: "voice-draft-1",
      selected: true,
      title: "Подготовить презентацию для Ассамблеи народов мира",
      projectId: "impact",
      dueDate: BASE_DAY,
      dueTime: null,
      priority: "NORMAL",
    },
    {
      id: "voice-draft-2",
      selected: true,
      title: "Отправить приглашение экспертам",
      projectId: null,
      dueDate: BASE_DAY,
      dueTime: null,
      priority: "NORMAL",
    },
  ];
}

function makeId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

interface TaskState {
  tasks: Task[];
  voiceDraft: VoiceDraftTask[];
  toggleTask: (id: string) => void;
  createTask: (input: TaskInput) => string;
  updateTask: (id: string, input: TaskInput) => void;
  setTaskStatus: (id: string, status: TaskStatus) => void;
  setPriority: (id: string, priority: TaskPriority) => void;
  resetVoiceDraft: () => void;
  updateVoiceDraft: (id: string, patch: Partial<VoiceDraftTask>) => void;
  confirmVoiceDraft: () => number;
}

export const useTaskStore = create<TaskState>((set, get) => ({
  tasks: createSeedTasks(),
  voiceDraft: createVoiceDraft(),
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
                input.status === "COMPLETED"
                  ? (task.completedAt ?? now)
                  : null,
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
  resetVoiceDraft: () => set({ voiceDraft: createVoiceDraft() }),
  updateVoiceDraft: (id, patch) => {
    set((state) => ({
      voiceDraft: state.voiceDraft.map((draft) => (draft.id === id ? { ...draft, ...patch } : draft)),
    }));
  },
  confirmVoiceDraft: () => {
    const selected = get().voiceDraft.filter((draft) => draft.selected && draft.projectId);
    if (selected.length === 0) return 0;

    const now = new Date().toISOString();
    const created: Task[] = selected.map((draft) => ({
      id: makeId("task"),
      title: draft.title.trim(),
      description: "",
      projectId: draft.projectId,
      dueDate: draft.dueDate,
      dueTime: draft.dueTime || null,
      dateApproximate: false,
      priority: draft.priority,
      status: "IN_PROGRESS",
      reminder: "DAY_BEFORE",
      reminderTime: null,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
    }));

    set((state) => ({
      tasks: [...created, ...state.tasks],
      voiceDraft: createVoiceDraft(),
    }));

    return created.length;
  },
}));
