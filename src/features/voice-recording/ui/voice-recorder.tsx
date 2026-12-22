"use client";

import { useEffect, useState } from "react";
import { Pause, Play, Square } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { formatClock } from "@/shared/lib/date";
import { cn } from "@/shared/lib/cn";
import { Waveform } from "./waveform";

export function VoiceRecorder({ onStop, onCancel }: { onStop: () => void; onCancel: () => void }) {
  const [seconds, setSeconds] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;

    const interval = window.setInterval(() => {
      setSeconds((value) => value + 1);
    }, 1000);

    return () => window.clearInterval(interval);
  }, [paused]);

  return (
    <div className="space-y-4">
      <Card className="flex flex-col items-center rounded-[28px] px-5 py-7">
        <span
          role="status"
          className={cn(
            "inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[12px] font-semibold",
            paused ? "bg-secondary text-muted-foreground" : "bg-success-soft text-success",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 rounded-full",
              paused ? "bg-muted-foreground/60" : "live-dot bg-success",
            )}
          />
          {paused ? "Запись на паузе" : "Идёт запись"}
        </span>

        <p
          className="mt-4 font-display text-[46px] font-extrabold leading-none tracking-[-0.03em] text-foreground tabular-nums"
          aria-label={`Время записи ${formatClock(seconds)}`}
        >
          {formatClock(seconds)}
        </p>

        <Waveform active={!paused} tone="success" className="mt-6 h-12" />

        <Button
          variant="ghost"
          size="sm"
          onClick={() => setPaused((value) => !value)}
          className="mt-4"
        >
          {paused ? <Play className="size-4" aria-hidden="true" /> : <Pause className="size-4" aria-hidden="true" />}
          {paused ? "Продолжить" : "Пауза"}
        </Button>

        <p className="mt-2 text-center text-[13px] leading-relaxed text-muted-foreground">
          После остановки появятся черновики задач.
        </p>
      </Card>

      <Button variant="danger" size="lg" className="w-full" onClick={onStop}>
        <Square className="size-4 fill-current" aria-hidden="true" />
        Остановить запись
      </Button>
      <Button
        variant="ghost"
        className="w-full text-primary-soft-foreground hover:bg-primary-soft hover:text-primary-soft-foreground"
        onClick={onCancel}
      >
        Отменить запись
      </Button>
    </div>
  );
}
