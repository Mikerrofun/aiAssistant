import Link from "next/link";
import { PenLine, Plus } from "lucide-react";
import type { Idea } from "@/entities/marketing/model/types";
import { IdeaCard } from "@/entities/marketing/ui/idea-card";
import { IdeaActions } from "@/features/marketing-ideas/ui/idea-actions";
import { formatLongDate } from "@/shared/lib/date";
import { revealDelay } from "@/shared/lib/motion";
import { buttonStyles } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { SectionHeader } from "@/shared/ui/section-header";

export function IdeasTab({ ideas, lastDigestDate }: { ideas: Idea[]; lastDigestDate: string }) {
  return (
    <section className="space-y-3">
      <SectionHeader
        title="Идеи от ИИ"
        subtitle="ИИ учитывает темы проектов, ваши прошлые публикации и свежие материалы из выбранных источников."
        action={
          <span className="whitespace-nowrap text-[12px] font-medium text-muted-foreground">
            {formatLongDate(lastDigestDate)}
          </span>
        }
      />
      {ideas.length === 0 ? (
        <EmptyState
          icon={<PenLine />}
          title="Идей пока нет"
          description="Новая подборка придёт в одно из окон доставки: понедельник, среда, четверг или суббота с 08:00 до 09:00 МСК."
          action={
            <Link
              href="/content/generate?mode=own"
              className={buttonStyles({ variant: "primary-soft", size: "sm" })}
            >
              <Plus className="size-4" aria-hidden="true" />
              Создать из своих материалов
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {ideas.map((idea, index) => (
            <IdeaCard
              key={idea.id}
              idea={idea}
              actions={<IdeaActions idea={idea} />}
              style={revealDelay(index)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
