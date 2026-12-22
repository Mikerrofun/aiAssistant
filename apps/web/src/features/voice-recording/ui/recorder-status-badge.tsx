import { cn } from "@/shared/lib/cn";
import type { RecorderStatus } from "../model/types";

const STATUS_LABELS: Record<RecorderStatus, string> = {
  idle: "Готово к записи",
  requesting: "Запрос доступа к микрофону…",
  recording: "Идёт запись",
  paused: "Запись на паузе",
  stopping: "Останавливаем…",
};

export function RecorderStatusBadge({ status }: { status: RecorderStatus }) {
  const active = status === "recording";
  const muted = status === "idle" || status === "paused" || status === "stopping" || status === "requesting";

  return (
    <span
      role="status"
      className={cn(
        "inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors duration-300",
        active ? "bg-success-soft text-success" : "bg-secondary text-muted-foreground",
        muted && "text-muted-foreground",
      )}
    >
      <span aria-hidden="true" className="relative flex size-1.5 items-center justify-center">
        {active ? (
          <span className="live-ring absolute inline-flex size-1.5 rounded-full bg-success" />
        ) : null}
        <span
          className={cn(
            "relative inline-flex size-1.5 rounded-full",
            active ? "live-dot bg-success" : "bg-muted-foreground/60",
          )}
        />
      </span>
      {STATUS_LABELS[status]}
    </span>
  );
}
