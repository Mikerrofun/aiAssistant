"use client";

import { Check } from "lucide-react";
import { cn } from "@/shared/lib/cn";

export function Checkbox({
  checked,
  onCheckedChange,
  label,
  disabled,
  className,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        onCheckedChange(!checked);
      }}
      className={cn(
        "flex size-[22px] shrink-0 items-center justify-center rounded-[7px] border-2 outline-none transition-[background-color,border-color,transform] duration-150 active:scale-90 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:opacity-50",
        checked
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border-strong bg-card hover:border-primary/60",
        className,
      )}
    >
      {checked ? (
        <Check className="size-3.5 animate-check-in" strokeWidth={3} aria-hidden="true" />
      ) : null}
    </button>
  );
}
