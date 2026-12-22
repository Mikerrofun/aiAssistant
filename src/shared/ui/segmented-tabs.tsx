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
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "flex gap-1 rounded-xl bg-secondary p-1",
        scrollable && "overflow-x-auto no-scrollbar",
        className,
      )}
    >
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
              "flex h-9 items-center justify-center rounded-lg px-3 text-[13px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/40",
              scrollable ? "shrink-0" : "min-w-0 flex-1",
              active
                ? variant === "solid"
                  ? "bg-primary text-primary-foreground shadow-[0_6px_16px_-8px_var(--primary)]"
                  : "bg-card text-foreground shadow-sm"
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
