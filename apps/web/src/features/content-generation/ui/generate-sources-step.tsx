"use client";

import type { Idea } from "@/entities/marketing/model/types";
import { EmptyState } from "@/shared/ui/empty-state";
import { OptionCard } from "@/shared/ui/option-card";

export function GenerateSourcesStep({
  ideas,
  ideaId,
  error,
  onSelect,
}: {
  ideas: Idea[];
  ideaId: string | null;
  error: string | null;
  onSelect: (ideaId: string) => void;
}) {
  return (
    <div className="space-y-2.5">
      <p className="text-[13px] font-medium text-muted-foreground">Идеи из последней подборки</p>
      {ideas.length === 0 ? (
        <EmptyState
          title="Свежих идей пока нет"
          description="Новая подборка появится в ближайшее окно доставки — понедельник, среда, четверг или суббота."
        />
      ) : (
        <div role="radiogroup" aria-label="Идеи из подборки" className="space-y-2.5">
          {ideas.map((idea) => (
            <OptionCard
              key={idea.id}
              soft
              selected={ideaId === idea.id}
              onSelect={() => onSelect(idea.id)}
              title={idea.title}
              meta={
                <span className="mt-1 block text-[12px] font-medium text-primary-soft-foreground">
                  {idea.sourceLabel}
                </span>
              }
            />
          ))}
        </div>
      )}
      {error ? (
        <p role="alert" className="text-[12px] font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
