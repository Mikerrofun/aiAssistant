"use client";

import { FileText, Plus } from "lucide-react";
import type { ProjectEntry } from "@/entities/project/model/types";
import { EntryCard } from "@/entities/project/ui/entry-card";
import { revealDelay } from "@/shared/lib/motion";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { SectionHeader } from "@/shared/ui/section-header";

export function ProjectMaterialsSection({
  entries,
  archived,
  onAdd,
}: {
  entries: ProjectEntry[];
  archived: boolean;
  onAdd: () => void;
}) {
  return (
    <section aria-labelledby="project-materials-heading" className="space-y-3">
      <SectionHeader
        id="project-materials-heading"
        title="Материалы"
        subtitle="Заметки, решения, договорённости и документы проекта"
        action={
          !archived ? (
            <Button variant="primary-soft" size="sm" onClick={onAdd}>
              <Plus className="size-4" aria-hidden="true" />
              Добавить
            </Button>
          ) : undefined
        }
      />

      {entries.length === 0 ? (
        <EmptyState
          icon={<FileText />}
          title="Материалов пока нет"
          description="Добавьте заметку, решение или договорённость — ассистент будет учитывать их в контексте проекта."
        />
      ) : (
        <div className="space-y-2.5">
          {entries.map((entry, index) => (
            <EntryCard key={entry.id} entry={entry} style={revealDelay(index)} />
          ))}
        </div>
      )}
    </section>
  );
}
