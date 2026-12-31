import * as React from "react";
import { cn } from "@/shared/lib/cn";

export function Card({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "rounded-card border border-border bg-card text-card-foreground shadow-[0_1px_2px_rgba(8,18,38,0.04),0_14px_34px_-26px_rgba(8,18,38,0.35)]",
        className,
      )}
      {...props}
    />
  );
}

export function CardList({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <Card
      className={cn("divide-y divide-border/70 overflow-hidden", className)}
      {...props}
    />
  );
}
