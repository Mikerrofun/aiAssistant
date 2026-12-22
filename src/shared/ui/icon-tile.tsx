import * as React from "react";
import { cn } from "@/shared/lib/cn";

export type IconTileTone = "primary" | "neutral" | "success" | "destructive" | "outline";
export type IconTileSize = "sm" | "md" | "lg";

const toneClasses: Record<IconTileTone, string> = {
  primary: "bg-primary-soft text-primary-soft-foreground",
  neutral: "bg-secondary text-muted-foreground",
  success: "bg-success-soft text-success",
  destructive: "bg-destructive-soft text-destructive",
  outline: "border border-border bg-card text-foreground",
};

const sizeClasses: Record<IconTileSize, string> = {
  sm: "size-8 rounded-[10px] [&>svg]:size-4",
  md: "size-10 rounded-xl [&>svg]:size-5",
  lg: "size-12 rounded-2xl [&>svg]:size-6",
};

export function IconTile({
  tone = "primary",
  size = "md",
  className,
  children,
}: {
  tone?: IconTileTone;
  size?: IconTileSize;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center",
        toneClasses[tone],
        sizeClasses[size],
        className,
      )}
    >
      {children}
    </span>
  );
}
