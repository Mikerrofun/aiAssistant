import { TaskForm } from "@/features/task-form/ui/task-form";

export function TaskCreatePage({ initialProjectId }: { initialProjectId?: string }) {
  return <TaskForm mode="create" initialProjectId={initialProjectId} />;
}
