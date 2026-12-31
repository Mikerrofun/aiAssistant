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
        "flex flex-col items-center rounded-card border border-dashed border-border-strong bg-card/70 px-6 py-10 text-center",
        className,
      )}
    >
      {icon ? (
        <span
          aria-hidden="true"
          className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-primary-soft text-primary [&>svg]:size-6"
        >
          {icon}
        </span>
      ) : null}
      <p className="font-display text-[16px] font-bold tracking-[-0.015em] text-foreground text-balance">{title}</p>
      {description ? (
        <p className="mt-2 max-w-[280px] text-[13px] leading-relaxed text-muted-foreground text-pretty">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
