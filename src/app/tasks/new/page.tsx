import { TaskCreatePage } from "@/pages/task-form/ui/task-create-page";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ project?: string | string[] }>;
}) {
  const { project } = await searchParams;
  const initialProjectId = typeof project === "string" ? project : undefined;
  return <TaskCreatePage initialProjectId={initialProjectId} />;
}
