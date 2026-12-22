export const MAX_TEXT_LENGTH = 10_000;
export const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
export const MAX_AUDIO_DURATION_MS = 5 * 60 * 1000;

export const ALLOWED_AUDIO_MIME_TYPES = [
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
  "audio/wav",
] as const;

export const PROMPT_NAMES = {
  transcriptCleanup: "transcript_cleanup",
  assistantMain: "assistant_main",
} as const;

export const ASSISTANT_KEY = "main";
