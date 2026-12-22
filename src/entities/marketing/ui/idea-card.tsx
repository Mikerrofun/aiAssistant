import type { CSSProperties, ReactNode } from "react";
import { Clock3, Link2 } from "lucide-react";
import { Card } from "@/shared/ui/card";
import { Chip } from "@/shared/ui/chip";
import { formatLongDate } from "@/shared/lib/date";
import type { Idea } from "../model/types";

export function IdeaCard({
  idea,
  actions,
  deferred,
  style,
}: {
  idea: Idea;
  actions?: ReactNode;
  deferred?: boolean;
  style?: CSSProperties;
}) {
  return (
    <Card style={style} className="reveal-item p-4">
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-display text-[15px] font-bold leading-snug tracking-[-0.01em] text-foreground text-pretty">
          {idea.title}
        </h3>
        {deferred && idea.deferredUntil ? (
          <Chip tone="primary" className="shrink-0">
            <Clock3 className="size-3" aria-hidden="true" />
            до {formatLongDate(idea.deferredUntil)}
          </Chip>
        ) : null}
      </div>
      <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground text-pretty">{idea.summary}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 font-medium text-primary-soft-foreground">
          <Link2 className="size-3.5" aria-hidden="true" />
          {idea.sourceLabel}
        </span>
        <span>{formatLongDate(idea.discoveredAt)}</span>
        {deferred && idea.deferredByUser ? <Chip tone="primary">Отложено вами</Chip> : null}
      </div>
      {actions ? <div className="mt-4 flex flex-wrap gap-2">{actions}</div> : null}
    </Card>
  );
}
