"use client";

import { useVoiceRecorder } from "../model/use-voice-recorder";
import { RecorderCard } from "./recorder-card";
import { RecorderControls } from "./recorder-controls";

export function VoiceRecorder({ onStop, onCancel }: { onStop: () => void; onCancel: () => void }) {
  const { seconds, isPaused, togglePause } = useVoiceRecorder();

  return (
    <div className="space-y-4">
      <RecorderCard seconds={seconds} paused={isPaused} onTogglePause={togglePause} />
      <RecorderControls onStop={onStop} onCancel={onCancel} />
    </div>
  );
}
