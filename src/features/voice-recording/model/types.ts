export type RecorderStatus = "idle" | "requesting" | "recording" | "paused" | "stopping";

export type WaveformTone = "success" | "primary" | "muted";

export type VoiceRecordingResult = {
  blob: Blob;
  durationMs: number;
  mimeType: string;
};
