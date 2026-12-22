import * as React from "react";
import { AlertCircle, Info } from "lucide-react";
import { cn } from "@/shared/lib/cn";

export function InfoNote({
  children,
  tone = "info",
  icon,
  className,
}: {
  children: React.ReactNode;
  tone?: "info" | "warning" | "success";
  icon?: React.ReactNode;
  className?: string;
}) {
  const toneClasses = {
    info: "bg-primary-soft text-primary-soft-foreground",
    warning: "bg-destructive-soft text-destructive",
    success: "bg-success-soft text-success",
  } as const;

  const defaultIcon =
    tone === "warning" ? (
      <AlertCircle className="size-4 shrink-0 translate-y-0.5" aria-hidden="true" />
    ) : (
      <Info className="size-4 shrink-0 translate-y-0.5" aria-hidden="true" />
    );

  return (
    <div
      className={cn(
        "flex gap-2.5 rounded-xl px-3.5 py-3 text-[13px] font-medium leading-relaxed",
        toneClasses[tone],
        className,
      )}
    >
      {icon ?? defaultIcon}
      <p className="min-w-0 text-pretty">{children}</p>
    </div>
  );
}
