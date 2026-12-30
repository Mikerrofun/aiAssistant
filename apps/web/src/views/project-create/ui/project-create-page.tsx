import { ProjectForm } from "@/features/project-form/ui/project-form";

export function ProjectCreatePage({ initialParentId }: { initialParentId?: string }) {
  return <ProjectForm initialParentId={initialParentId} />;
}
