import { AdapterError } from "@/shared/lib/errors";
import { withRetry } from "@/shared/lib/retry";
import type { SttAdapter } from "@/features/voice-input/model/types";
import { getSttConfig, type SttConfig } from "./config";

const MIME_EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "mp4",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
};

export function baseMimeType(mimeType: string): string {
  return mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
}

async function transcribeOnce(config: SttConfig, audio: Buffer, mimeType: string): Promise<string> {
  const baseMime = baseMimeType(mimeType);
  const extension = MIME_EXTENSIONS[baseMime] ?? "webm";
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)], { type: baseMime || "application/octet-stream" }), `audio.${extension}`);
  form.append("model", config.model);
  if (config.language) form.append("language", config.language);
  form.append("response_format", "json");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);

  try {
    const headers: Record<string, string> = {};
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;

    const response = await fetch(`${config.baseUrl}/audio/transcriptions`, {
      method: "POST",
      headers,
      body: form,
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new AdapterError("stt_http_error", "STT request failed", { status: response.status });
    }

    const body = await response.text();
    if (!body.trim()) {
      throw new AdapterError("empty_stt_response", "STT returned empty body", { retryable: true });
    }

    let text: string | null = null;
    try {
      const parsed = JSON.parse(body) as { text?: unknown };
      if (typeof parsed.text === "string") text = parsed.text;
    } catch {
      text = body;
    }

    if (!text || !text.trim()) {
      throw new AdapterError("empty_stt_response", "STT returned empty transcript", { retryable: true });
    }

    return text.trim();
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      const timeoutError = new Error("STT request timeout");
      timeoutError.name = "TimeoutError";
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export const whisperStt: SttAdapter = {
  async transcribeAudio({ audio, mimeType }) {
    const config = getSttConfig();
    return withRetry(() => transcribeOnce(config, audio, mimeType));
  },
};
