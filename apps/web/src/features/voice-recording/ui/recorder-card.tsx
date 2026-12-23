"use client";

import { Loader2, Mic, Pause, Play } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import type { RecorderStatus } from "../model/types";
import { RecorderStatusBadge } from "./recorder-status-badge";
import { RecorderTimer } from "./recorder-timer";
import { Waveform } from "./waveform";

const HINTS: Partial<Record<RecorderStatus, string>> = {
  idle: "Нажмите, чтобы начать запись. Максимум — 5 минут.",
  recording: "После остановки появится итоговый транскрипт.",
  paused: "Запись приостановлена. Можно продолжить или остановить.",
  stopping: "Сохраняем запись…",
  requesting: "Разрешите доступ к микрофону в браузере.",
};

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
  const paused = status === "paused" || status === "idle" || status === "stopping" || status === "requesting";

  return (
    <Card className="flex flex-col items-center rounded-[28px] px-5 py-7">
      <RecorderStatusBadge status={status} />
      <RecorderTimer seconds={seconds} paused={paused} />
      <Waveform active={active} tone="success" className="mt-6 h-12" />

      {status === "idle" ? (
        <Button onClick={onStart} className="mt-4 px-5">
          <Mic className="size-4" aria-hidden="true" />
          Начать запись
        </Button>
      ) : null}

      {status === "requesting" ? (
        <Button disabled className="mt-4 px-5">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Запрос доступа…
        </Button>
      ) : null}

      {status === "recording" || status === "paused" ? (
        <Button variant="ghost" size="sm" onClick={onTogglePause} className="mt-4">
          {paused ? (
            <Play className="size-4" aria-hidden="true" />
          ) : (
            <Pause className="size-4" aria-hidden="true" />
          )}
          {paused ? "Продолжить" : "Пауза"}
        </Button>
      ) : null}

      {status === "stopping" ? (
        <Button disabled variant="ghost" size="sm" className="mt-4">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Останавливаем…
        </Button>
      ) : null}

      <p className="mt-2 text-center text-[13px] leading-relaxed text-muted-foreground">
        {HINTS[status] ?? HINTS.idle}
      </p>
    </Card>
  );
}
