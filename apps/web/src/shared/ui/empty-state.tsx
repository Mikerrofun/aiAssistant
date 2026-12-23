import * as React from "react";
import { cn } from "@/shared/lib/cn";

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center rounded-2xl border border-dashed border-border-strong bg-card/60 px-5 py-9 text-center",
        className,
      )}
    >
      {icon ? (
        <span
          aria-hidden="true"
          className="mb-3.5 flex size-12 items-center justify-center rounded-2xl bg-primary-soft text-primary-soft-foreground [&>svg]:size-5"
        >
          {icon}
        </span>
      ) : null}
      <p className="font-display text-[15px] font-bold tracking-tight text-foreground text-balance">{title}</p>
      {description ? (
        <p className="mt-1.5 max-w-[280px] text-[13px] leading-relaxed text-muted-foreground text-pretty">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
