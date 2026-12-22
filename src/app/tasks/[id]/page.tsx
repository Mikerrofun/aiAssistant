import { TaskEditPage } from "@/pages/task-form/ui/task-edit-page";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TaskEditPage taskId={id} />;
}
