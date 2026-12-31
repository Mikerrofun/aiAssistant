import * as React from "react";
import { cn } from "@/shared/lib/cn";

export function PageHeading({
  eyebrow,
  title,
  description,
  action,
  className,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-3", className)}>
      <div className="min-w-0 flex-1">
        {eyebrow ? (
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-primary">{eyebrow}</p>
        ) : null}
        <h1 className="font-display text-[28px] font-extrabold leading-[1.08] tracking-[-0.03em] text-foreground text-balance">
          {title}
        </h1>
        {description ? (
          <p className="mt-1.5 max-w-[30rem] text-[14px] leading-relaxed text-muted-foreground text-pretty">
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div className="flex shrink-0 items-center pt-1">{action}</div> : null}
    </div>
  );
}
