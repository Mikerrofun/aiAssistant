import { apiRequest } from "@/shared/api/http";
import type { WorkspaceMeta } from "@/shared/api/workspace-meta";
import type { Task, TaskInput, TaskStatus } from "../model/types";

export async function fetchTasksMetaApi(): Promise<WorkspaceMeta> {
  return apiRequest<WorkspaceMeta>("/api/tasks/meta");
}

export async function fetchTasksApi(params?: {
  projectId?: string;
  includeSubprojects?: boolean;
  status?: TaskStatus;
  includeArchivedProjects?: boolean;
}): Promise<Task[]> {
  const search = new URLSearchParams();
  if (params?.projectId) search.set("projectId", params.projectId);
  if (params?.includeSubprojects) search.set("includeSubprojects", "true");
  if (params?.status) search.set("status", params.status);
  if (params?.includeArchivedProjects) search.set("includeArchivedProjects", "true");
  const qs = search.toString();
  const data = await apiRequest<{ tasks: Task[] }>(`/api/tasks${qs ? `?${qs}` : ""}`);
  return data.tasks;
}

export async function fetchTaskByIdApi(id: string): Promise<Task> {
  const data = await apiRequest<{ task: Task }>(`/api/tasks/${encodeURIComponent(id)}`);
  return data.task;
}

export async function createTaskApi(input: TaskInput): Promise<Task> {
  const reminder =
    input.reminder && input.reminder.kind !== "NONE" ? input.reminder : undefined;
  const data = await apiRequest<{ task: Task }>("/api/tasks", {
    method: "POST",
    body: JSON.stringify({
      projectId: input.projectId,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      owner: input.owner?.trim() || null,
      assignee: input.assignee?.trim() || null,
      nextStep: input.nextStep?.trim() || null,
      dueDate: input.dueDate || null,
      dueTime: input.dueTime || null,
      dateApproximate: Boolean(input.dateApproximate),
      priority: input.priority,
      status: input.status,
      ...(reminder ? { reminder } : {}),
    }),
  });
  return data.task;
}

export async function updateTaskApi(id: string, input: Partial<TaskInput>): Promise<Task> {
  const data = await apiRequest<{ task: Task }>(`/api/tasks/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({
      ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
      ...(input.title !== undefined ? { title: input.title.trim() } : {}),
      ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
      ...(input.owner !== undefined ? { owner: input.owner?.trim() || null } : {}),
      ...(input.assignee !== undefined ? { assignee: input.assignee?.trim() || null } : {}),
      ...(input.nextStep !== undefined ? { nextStep: input.nextStep?.trim() || null } : {}),
      ...(input.dueDate !== undefined ? { dueDate: input.dueDate || null } : {}),
      ...(input.dueTime !== undefined ? { dueTime: input.dueTime || null } : {}),
      ...(input.dateApproximate !== undefined ? { dateApproximate: Boolean(input.dateApproximate) } : {}),
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    }),
  });
  return data.task;
}

export async function setTaskStatusApi(id: string, status: TaskStatus): Promise<Task> {
  const data = await apiRequest<{ task: Task }>(`/api/tasks/${encodeURIComponent(id)}/status`, {
    method: "POST",
    body: JSON.stringify({ status }),
  });
  return data.task;
}
