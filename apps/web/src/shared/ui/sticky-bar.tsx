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
        "sticky z-20 -mx-4 mt-6 rounded-t-[1.75rem] border-t border-border/60 bg-card/95 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3.5 shadow-[0_-18px_40px_-30px_rgba(8,18,38,0.45)] backdrop-blur-md",
        offsetForNav ? "bottom-0" : "bottom-0",
        className,
      )}
    >
      {children}
    </div>
  );
}
