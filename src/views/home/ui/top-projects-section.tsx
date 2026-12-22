import Link from "next/link";
import type { Project } from "@/entities/project/model/types";
import { ProjectCard } from "@/entities/project/ui/project-card";
import { revealDelay } from "@/shared/lib/motion";
import { EmptyState } from "@/shared/ui/empty-state";
import { SectionHeader } from "@/shared/ui/section-header";

export function TopProjectsSection({
  projects,
  activeCounts,
}: {
  projects: Project[];
  activeCounts: Map<string, number>;
}) {
  return (
    <section aria-labelledby="projects-heading" className="space-y-3">
      <SectionHeader
        id="projects-heading"
        title="Проекты"
        action={
          <Link
            href="/projects"
            className="rounded-lg px-1 py-0.5 text-[13px] font-semibold text-primary outline-none transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            Все проекты
          </Link>
        }
      />

      {projects.length === 0 ? (
        <EmptyState
          title="Проектов пока нет"
          description="Создайте первый проект, чтобы задачи и материалы группировались по направлениям."
        />
      ) : (
        <div className="space-y-2.5">
          {projects.map((project, index) => (
            <ProjectCard
              key={project.id}
              project={project}
              activeTasksCount={activeCounts.get(project.id) ?? 0}
              style={revealDelay(index, 45, 4)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
