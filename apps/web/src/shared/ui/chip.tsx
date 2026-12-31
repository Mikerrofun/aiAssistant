import * as React from "react";
import { cn } from "@/shared/lib/cn";

export type ChipTone = "neutral" | "primary" | "destructive" | "success" | "outline";

const toneClasses: Record<ChipTone, string> = {
  neutral: "bg-secondary text-muted-foreground",
  primary: "bg-primary-soft text-primary-soft-foreground",
  destructive: "bg-destructive-soft text-destructive",
  success: "bg-success-soft text-success",
  outline: "border border-border bg-card text-muted-foreground",
};

export function Chip({
  tone = "neutral",
  className,
  children,
}: {
  tone?: ChipTone;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-semibold leading-none",
        toneClasses[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
