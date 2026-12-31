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
    <div className={cn("space-y-1", className)}>
      <div className="flex items-center justify-between gap-3">
        <h2
          id={id}
          className="min-w-0 font-display text-[17px] font-bold leading-tight tracking-[-0.015em] text-foreground text-balance"
        >
          {title}
        </h2>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      {subtitle ? (
        <p className="text-[13px] leading-relaxed text-muted-foreground text-pretty">{subtitle}</p>
      ) : null}
    </div>
  );
}
