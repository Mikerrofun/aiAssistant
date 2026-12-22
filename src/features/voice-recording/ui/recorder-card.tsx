"use client";

import { Pause, Play } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { RecorderStatusBadge } from "./recorder-status-badge";
import { RecorderTimer } from "./recorder-timer";
import { Waveform } from "./waveform";

export function RecorderCard({
  seconds,
  paused,
  onTogglePause,
}: {
  seconds: number;
  paused: boolean;
  onTogglePause: () => void;
}) {
  return (
    <Card className="flex flex-col items-center rounded-[28px] px-5 py-7">
      <RecorderStatusBadge paused={paused} />
      <RecorderTimer seconds={seconds} paused={paused} />
      <Waveform active={!paused} tone="success" className="mt-6 h-12" />

      <Button variant="ghost" size="sm" onClick={onTogglePause} className="mt-4">
        {paused ? (
          <Play className="size-4" aria-hidden="true" />
        ) : (
          <Pause className="size-4" aria-hidden="true" />
        )}
        {paused ? "Продолжить" : "Пауза"}
      </Button>

      <p className="mt-2 text-center text-[13px] leading-relaxed text-muted-foreground">
        После остановки появятся черновики задач.
      </p>
    </Card>
  );
}
