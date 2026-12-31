"use client";

import { cn } from "@/shared/lib/cn";

export interface SegmentedTabItem {
  value: string;
  label: string;
  count?: number;
}

export function SegmentedTabs({
  items,
  value,
  onChange,
  variant = "pill",
  scrollable,
  ariaLabel,
  className,
}: {
  items: SegmentedTabItem[];
  value: string;
  onChange: (value: string) => void;
  variant?: "pill" | "solid";
  scrollable?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const activeIndex = Math.max(
    0,
    items.findIndex((item) => item.value === value),
  );
  const solid = variant === "solid";

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "relative flex rounded-full border border-border/70 bg-secondary/80 p-1 shadow-[inset_0_1px_2px_rgba(8,18,38,0.05)]",
        scrollable ? "gap-0.5 overflow-x-auto no-scrollbar" : "gap-0",
        className,
      )}
    >
      {!scrollable && items.length > 0 ? (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-y-1 left-1 rounded-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
            solid
              ? "bg-primary shadow-[0_8px_18px_-10px_var(--primary)]"
              : "bg-card shadow-[0_2px_8px_-2px_rgba(8,18,38,0.18)]",
          )}
          style={{
            width: `calc((100% - 0.5rem) / ${items.length})`,
            transform: `translateX(calc(${activeIndex} * 100%))`,
          }}
        />
      ) : null}
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={cn(
              "relative z-10 flex h-9 items-center justify-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold outline-none transition-[color,background-color,transform] duration-200 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-ring/40",
              scrollable ? "shrink-0 px-2.5 text-[12px]" : "min-w-0 flex-1 px-2",
              scrollable
                ? active
                  ? solid
                    ? "bg-primary text-primary-foreground shadow-[0_8px_18px_-10px_var(--primary)]"
                    : "bg-card text-foreground shadow-[0_2px_8px_-2px_rgba(8,18,38,0.18)]"
                  : "text-muted-foreground hover:text-foreground"
                : active
                  ? solid
                    ? "text-primary-foreground"
                    : "text-foreground"
                  : "text-muted-foreground hover:text-foreground",
            )}
          >
            <span className="whitespace-nowrap">
              {item.label}
              {item.count !== undefined ? ` · ${item.count}` : ""}
            </span>
          </button>
        );
      })}
    </div>
  );
}
