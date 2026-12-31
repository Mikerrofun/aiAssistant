"use client";

import { Loader2, Mic, Pause, Play } from "lucide-react";
import { Card } from "@/shared/ui/card";
import type { RecorderStatus } from "../model/types";
import { RecorderStatusBadge } from "./recorder-status-badge";
import { RecorderTimer } from "./recorder-timer";
import { Waveform } from "./waveform";

export function RecorderCard({
  status,
  seconds,
  onStart,
  onTogglePause,
}: {
  status: RecorderStatus;
  seconds: number;
  onStart: () => void;
  onTogglePause: () => void;
}) {
  const active = status === "recording";
  const live = status === "recording" || status === "paused";
  const requesting = status === "requesting";

  if (!live && status !== "stopping") {
    return (
      <Card className="flex flex-col items-center px-6 pb-7 pt-9">
        <button
          type="button"
          onClick={onStart}
          disabled={requesting}
          aria-label={requesting ? "Запрос доступа к микрофону" : "Начать запись голоса"}
          className="group relative flex size-28 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[0_20px_40px_-16px_var(--primary),inset_0_1px_0_rgba(255,255,255,0.2)] outline-none transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-[1.03] active:scale-95 focus-visible:ring-4 focus-visible:ring-ring/25 disabled:cursor-wait disabled:hover:scale-100"
        >
          {!requesting ? (
            <span
              aria-hidden="true"
              className="mic-ring pointer-events-none absolute inset-0 rounded-full border-2 border-primary/40"
            />
          ) : null}
          {requesting ? (
            <Loader2 className="size-10 animate-spin" aria-hidden="true" />
          ) : (
            <Mic
              className="size-10 transition-transform duration-200 group-hover:scale-105"
              strokeWidth={2}
              aria-hidden="true"
            />
          )}
        </button>
        <p className="mt-5 text-center text-[13px] font-medium leading-relaxed text-muted-foreground">
          {requesting ? "Разрешите доступ к микрофону" : "Нажмите, чтобы начать запись"}
        </p>
      </Card>
    );
  }

  return (
    <Card className="flex flex-col items-center px-5 pb-6 pt-6">
      <RecorderStatusBadge status={status} />
      <RecorderTimer seconds={seconds} paused={!active} />
      <Waveform active={active} tone="primary" className="mt-4 h-10" />

      {live ? (
        <button
          type="button"
          onClick={onTogglePause}
          aria-label={active ? "Поставить запись на паузу" : "Продолжить запись"}
          className="mt-5 flex size-12 items-center justify-center rounded-full border border-border-strong bg-card text-foreground outline-none transition-[transform,background-color] duration-150 hover:bg-secondary/70 active:scale-95 focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          {active ? (
            <Pause className="size-5" aria-hidden="true" />
          ) : (
            <Play className="size-5" aria-hidden="true" />
          )}
        </button>
      ) : (
        <span
          aria-hidden="true"
          className="mt-5 flex size-12 items-center justify-center rounded-full bg-secondary text-muted-foreground"
        >
          <Loader2 className="size-5 animate-spin" />
        </span>
      )}
    </Card>
  );
}
