import { cn } from "@/shared/lib/cn";

export function RecorderStatusBadge({ paused }: { paused: boolean }) {
  return (
    <span
      role="status"
      className={cn(
        "inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors duration-300",
        paused ? "bg-secondary text-muted-foreground" : "bg-success-soft text-success",
      )}
    >
      <span aria-hidden="true" className="relative flex size-1.5 items-center justify-center">
        {!paused ? (
          <span className="live-ring absolute inline-flex size-1.5 rounded-full bg-success" />
        ) : null}
        <span
          className={cn(
            "relative inline-flex size-1.5 rounded-full",
            paused ? "bg-muted-foreground/60" : "live-dot bg-success",
          )}
        />
      </span>
      {paused ? "Запись на паузе" : "Идёт запись"}
    </span>
  );
}
