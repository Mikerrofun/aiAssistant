"use client";

import * as React from "react";
import { Check } from "lucide-react";
import { cn } from "@/shared/lib/cn";

export function OptionCard({
  selected,
  onSelect,
  title,
  description,
  leading,
  meta,
  soft,
  role = "radio",
  className,
}: {
  selected: boolean;
  onSelect: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  leading?: React.ReactNode;
  meta?: React.ReactNode;
  soft?: boolean;
  role?: "radio" | "checkbox";
  className?: string;
}) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "group flex w-full items-start gap-3 rounded-2xl border bg-card p-3.5 text-left outline-none transition-[border-color,background-color,box-shadow,transform] duration-200 active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-ring/40",
        selected
          ? cn("border-primary ring-1 ring-primary/25", soft && "bg-primary-soft/30")
          : "border-border hover:bg-secondary/30",
        className,
      )}
    >
      {leading}
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-snug text-foreground">{title}</span>
        {description ? (
          <span className="mt-0.5 block text-[13px] leading-relaxed text-muted-foreground">
            {description}
          </span>
        ) : null}
        {meta}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "mt-1 flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition-[border-color,background-color,transform] duration-200",
          selected
            ? "scale-100 border-primary bg-primary"
            : "scale-95 border-border-strong group-hover:border-primary/50",
        )}
      >
        {selected ? (
          <Check className="size-3 animate-check-in text-primary-foreground" strokeWidth={3} />
        ) : null}
      </span>
    </button>
  );
}
