import { TaskForm } from "@/features/task-form/ui/task-form";

export function TaskEditPage({ taskId }: { taskId: string }) {
  return <TaskForm mode="edit" taskId={taskId} />;
}
