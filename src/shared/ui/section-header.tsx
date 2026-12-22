import * as React from "react";
import { cn } from "@/shared/lib/cn";

export function SectionHeader({
  id,
  title,
  subtitle,
  action,
  className,
}: {
  id?: string;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-end justify-between gap-3", className)}>
      <div className="min-w-0">
        <h2
          id={id}
          className="font-display text-[18px] font-bold leading-tight tracking-[-0.01em] text-foreground"
        >
          {title}
        </h2>
        {subtitle ? (
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground text-pretty">{subtitle}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0 pb-0.5">{action}</div> : null}
    </div>
  );
}
