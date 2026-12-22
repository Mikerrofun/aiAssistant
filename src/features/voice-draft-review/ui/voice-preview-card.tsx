"use client";

import { Pause, Play } from "lucide-react";
import { Waveform } from "@/features/voice-recording";
import { formatClock } from "@/shared/lib/date";
import { Card } from "@/shared/ui/card";
import { IconButton } from "@/shared/ui/icon-button";

export function VoicePreviewCard({
  playing,
  seconds,
  onTogglePlay,
}: {
  playing: boolean;
  seconds: number;
  onTogglePlay: () => void;
}) {
  return (
    <Card className="flex items-center gap-3 p-3">
      <IconButton
        variant="primary-soft"
        size="lg"
        onClick={onTogglePlay}
        aria-label={playing ? "Пауза записи" : "Воспроизвести запись"}
      >
        {playing ? (
          <Pause className="size-4.5 fill-current" aria-hidden="true" />
        ) : (
          <Play className="size-4.5 fill-current" aria-hidden="true" />
        )}
      </IconButton>
      <Waveform active={playing} tone="primary" maxHeight={32} className="h-9 min-w-0 flex-1" />
      <span className="shrink-0 text-[13px] font-medium tabular-nums text-muted-foreground">
        {formatClock(seconds)}
      </span>
    </Card>
  );
}
