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
    <div className="space-y-5">
      <RecorderCard status={status} seconds={seconds} onStart={onStart} onTogglePause={onTogglePause} />

      {error ? (
        <p
          role="alert"
          className="rounded-2xl bg-destructive-soft px-4 py-3 text-[13px] font-medium leading-relaxed text-destructive"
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
