import { ProjectCreatePage } from "@/views/project-create/ui/project-create-page";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ parentId?: string | string[] }>;
}) {
  const { parentId } = await searchParams;
  const initialParentId = typeof parentId === "string" ? parentId : undefined;
  return <ProjectCreatePage initialParentId={initialParentId} />;
}
