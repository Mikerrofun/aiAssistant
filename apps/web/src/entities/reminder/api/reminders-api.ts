import { apiRequest } from "@/shared/api/http";
import type {
  Reminder,
  ReminderDraft,
  ReminderStatus,
  ReminderWithTask,
  UpdateReminderInput,
} from "../model/types";

export async function fetchRemindersApi(params?: {
  taskId?: string;
  status?: ReminderStatus;
}): Promise<ReminderWithTask[]> {
  const search = new URLSearchParams();
  if (params?.taskId) search.set("taskId", params.taskId);
  if (params?.status) search.set("status", params.status);
  const qs = search.toString();
  const data = await apiRequest<{ reminders: ReminderWithTask[] }>(
    `/api/reminders${qs ? `?${qs}` : ""}`,
  );
  return data.reminders;
}

export async function createTaskReminderApi(
  taskId: string,
  draft: ReminderDraft,
): Promise<Reminder> {
  const data = await apiRequest<{ reminder: Reminder }>(
    `/api/tasks/${encodeURIComponent(taskId)}/reminders`,
    {
      method: "POST",
      body: JSON.stringify(draft),
    },
  );
  return data.reminder;
}

export async function updateReminderApi(
  id: string,
  patch: UpdateReminderInput,
): Promise<Reminder> {
  const data = await apiRequest<{ reminder: Reminder }>(
    `/api/reminders/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(patch),
    },
  );
  return data.reminder;
}

export async function cancelReminderApi(id: string): Promise<Reminder> {
  const data = await apiRequest<{ reminder: Reminder }>(
    `/api/reminders/${encodeURIComponent(id)}/cancel`,
    { method: "POST" },
  );
  return data.reminder;
}
