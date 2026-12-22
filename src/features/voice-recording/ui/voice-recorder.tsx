"use client";

import type { RecorderStatus } from "../model/types";
import { RecorderCard } from "./recorder-card";
import { RecorderControls } from "./recorder-controls";

export function VoiceRecorder({
  status,
  seconds,
  error,
  onStart,
  onTogglePause,
  onStop,
  onCancel,
}: {
  status: RecorderStatus;
  seconds: number;
  error?: string | null;
  onStart: () => void;
  onTogglePause: () => void;
  onStop: () => void;
  onCancel: () => void;
}) {
  const canStop = status === "recording" || status === "paused";

  return (
    <div className="space-y-4">
      <RecorderCard status={status} seconds={seconds} onStart={onStart} onTogglePause={onTogglePause} />

      {error ? (
        <p
          role="alert"
          className="rounded-xl bg-destructive-soft px-3.5 py-2.5 text-[13px] leading-relaxed font-medium text-destructive"
        >
          {error}
        </p>
      ) : null}

      {status !== "idle" ? (
        <RecorderControls
          onStop={onStop}
          onCancel={onCancel}
          stopDisabled={!canStop}
          cancelDisabled={status === "stopping"}
        />
      ) : null}
    </div>
  );
}
