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

  return (
    <span
      role="status"
      className={cn(
        "inline-flex items-center gap-2 text-[12px] font-semibold tracking-tight transition-colors duration-300",
        active ? "text-primary" : "text-muted-foreground",
      )}
    >
      <span aria-hidden="true" className="relative flex size-2 items-center justify-center">
        {active ? (
          <span className="live-ring absolute inline-flex size-2 rounded-full bg-primary" />
        ) : null}
        <span
          className={cn(
            "relative inline-flex size-2 rounded-full",
            active ? "live-dot bg-primary" : "bg-muted-foreground/50",
          )}
        />
      </span>
      {STATUS_LABELS[status]}
    </span>
  );
}
