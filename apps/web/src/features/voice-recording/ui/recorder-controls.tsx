"use client";

import { Square, X } from "lucide-react";

export function RecorderControls({
  onStop,
  onCancel,
  stopDisabled,
  cancelDisabled,
}: {
  onStop: () => void;
  onCancel: () => void;
  stopDisabled?: boolean;
  cancelDisabled?: boolean;
}) {
  return (
    <div className="flex items-end justify-center gap-10">
      <div className="flex w-16 flex-col items-center gap-2">
        <span className="flex h-16 items-center">
          <button
            type="button"
            onClick={onCancel}
            disabled={cancelDisabled}
            aria-label="Отменить запись"
            className="flex size-12 items-center justify-center rounded-full bg-secondary text-foreground outline-none transition-[transform,background-color] duration-150 hover:bg-secondary/70 active:scale-95 focus-visible:ring-2 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-40"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </span>
        <span className="text-[11px] font-medium leading-none text-muted-foreground">Отмена</span>
      </div>

      <div className="flex w-16 flex-col items-center gap-2">
        <span className="flex h-16 items-center">
          <button
            type="button"
            onClick={onStop}
            disabled={stopDisabled}
            aria-label="Остановить запись"
            className="flex size-16 items-center justify-center rounded-full bg-destructive text-destructive-foreground shadow-[0_16px_32px_-14px_var(--destructive),inset_0_1px_0_rgba(255,255,255,0.18)] outline-none transition-[transform,background-color] duration-150 hover:bg-destructive/92 active:scale-95 focus-visible:ring-2 focus-visible:ring-destructive/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-40"
          >
            <Square className="size-6 fill-current" aria-hidden="true" />
          </button>
        </span>
        <span className="text-[11px] font-semibold leading-none text-foreground">Стоп</span>
      </div>
    </div>
  );
}
