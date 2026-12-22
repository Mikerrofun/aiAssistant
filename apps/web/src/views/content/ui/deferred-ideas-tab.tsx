import { PenLine } from "lucide-react";
import type { Idea } from "@/entities/marketing/model/types";
import { IdeaCard } from "@/entities/marketing/ui/idea-card";
import { IdeaActions } from "@/features/marketing-ideas/ui/idea-actions";
import { revealDelay } from "@/shared/lib/motion";
import { EmptyState } from "@/shared/ui/empty-state";
import { SectionHeader } from "@/shared/ui/section-header";

export function DeferredIdeasTab({ ideas }: { ideas: Idea[] }) {
  return (
    <section className="space-y-3">
      <SectionHeader
        title="Отложенные идеи"
        subtitle="Идея вернётся в первой позиции ближайшей подборки после выбранной даты."
      />
      {ideas.length === 0 ? (
        <EmptyState
          icon={<PenLine />}
          title="Отложенных идей нет"
          description="Отложите идею, чтобы вернуться к ней позже — она появится в ближайшей подборке с пометкой «Отложено вами»."
        />
      ) : (
        <div className="space-y-3">
          {ideas.map((idea, index) => (
            <IdeaCard
              key={idea.id}
              idea={idea}
              deferred
              actions={<IdeaActions idea={idea} deferred />}
              style={revealDelay(index)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
