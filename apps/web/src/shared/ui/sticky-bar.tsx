import * as React from "react";
import { cn } from "@/shared/lib/cn";

export function StickyBar({
  children,
  className,
  offsetForNav,
}: {
  children: React.ReactNode;
  className?: string;
  offsetForNav?: boolean;
}) {
  return (
    <div
      className={cn(
        "sticky z-20 -mx-4 mt-6 border-t border-border/70 bg-card/92 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md",
        offsetForNav ? "bottom-0" : "bottom-0",
        className,
      )}
    >
      {children}
    </div>
  );
}
