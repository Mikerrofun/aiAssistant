import { formatClock } from "@/shared/lib/date";
import { cn } from "@/shared/lib/cn";

export function RecorderTimer({ seconds, paused }: { seconds: number; paused: boolean }) {
  const label = formatClock(seconds);

  return (
    <p
      role="timer"
      aria-label={`Время записи ${label}`}
      className={cn(
        "mt-3 font-display text-[42px] font-extrabold leading-none tracking-[-0.03em] tabular-nums transition-colors duration-300",
        paused ? "text-muted-foreground" : "text-foreground",
      )}
    >
      {label}
    </p>
  );
}
