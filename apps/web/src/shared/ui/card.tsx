import * as React from "react";
import { cn } from "@/shared/lib/cn";

export function Card({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-border bg-card text-card-foreground shadow-[0_1px_2px_rgba(16,24,40,0.04)]",
        className,
      )}
      {...props}
    />
  );
}

export function CardList({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <Card
      className={cn("divide-y divide-border/80 overflow-hidden", className)}
      {...props}
    />
  );
}
