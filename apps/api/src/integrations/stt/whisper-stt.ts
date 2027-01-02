import { STT_CHAIN, type SttRoutingCandidate, type SttRoutingProviderId } from "@/features/assistant/models/registry";
import type {
  SttAdapter,
  SttTranscriptionResult,
  SttUsage,
} from "@/features/assistant/voice-input/model/types";
import { extractErrorMeta, recordError } from "@/shared/lib/error-logger";
import { AdapterError } from "@/shared/lib/errors";
import { getSttConfig, type SttConfig } from "./config";

const AUDIO_FORMATS: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
};

export function baseMimeType(mimeType: string): string {
  return mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
}

export function buildSttProviderPreference(candidate: SttRoutingCandidate) {
  return { only: [candidate.provider], allow_fallbacks: false };
}

function nonNegativeNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

export function parseSttUsage(value: unknown, durationMs?: number): SttUsage {
  const usage = asRecord(value) ?? {};
  const details = asRecord(usage.completion_tokens_details);
  const reportedSeconds = nonNegativeNumber(
    usage.seconds ?? usage.duration ?? usage.duration_seconds ?? usage.audio_seconds,
  );
  const fallbackSeconds =
    typeof durationMs === "number" && Number.isFinite(durationMs) && durationMs > 0
      ? durationMs / 1000
      : null;

  return {
    costUsd: nonNegativeNumber(usage.cost ?? usage.cost_usd ?? usage.total_cost),
    promptTokens: nonNegativeNumber(usage.prompt_tokens ?? usage.input_tokens),
    completionTokens: nonNegativeNumber(usage.completion_tokens ?? usage.output_tokens),
    reasoningTokens: nonNegativeNumber(usage.reasoning_tokens ?? details?.reasoning_tokens),
    durationSeconds: reportedSeconds ?? fallbackSeconds,
  };
}

function parseTranscriptBody(body: string): { text: string | null; usage: unknown } {
  try {
    const parsed = JSON.parse(body) as unknown;
    const record = asRecord(parsed);
    if (record) {
      return {
        text: typeof record.text === "string" ? record.text : null,
        usage: record.usage,
      };
    }
  } catch {
    // Older OpenAI-compatible providers may return the transcript as plain text.
  }
  return { text: body, usage: undefined };
}

type SttCandidateResult = Omit<SttTranscriptionResult, "errors">;

function sttErrorLabel(error: unknown): string {
  if (error instanceof AdapterError) return error.code;
  if (error instanceof Error) return error.message;
  return "stt_error";
}

async function transcribeCandidateOnce(
  config: SttConfig,
  candidate: SttRoutingCandidate,
  audio: Buffer,
  format: string,
  durationMs?: number,
): Promise<SttCandidateResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);

  try {
    const response = await fetch(`${config.baseUrl}/audio/transcriptions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        model: candidate.model.id,
        input_audio: {
          data: audio.toString("base64"),
          format,
        },
        ...(config.language ? { language: config.language } : {}),
        response_format: "json",
        provider: buildSttProviderPreference(candidate),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new AdapterError("stt_http_error", "STT request failed", { status: response.status });
    }

    const body = await response.text();
    if (!body.trim()) {
      throw new AdapterError("empty_stt_response", "STT returned empty body", { retryable: true });
    }

    const parsed = parseTranscriptBody(body);
    const text = parsed.text?.trim();
    if (!text) {
      throw new AdapterError("empty_stt_response", "STT returned empty transcript", { retryable: true });
    }

    return {
      text,
      modelId: candidate.model.id,
      providerId: candidate.model.providerId,
      routingProvider: candidate.provider,
      usage: parseSttUsage(parsed.usage, durationMs),
      requests: 1,
      attemptedProviders: [candidate.provider],
    };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new AdapterError("stt_timeout", "STT request timeout", { retryable: true, cause: error });
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export const whisperStt: SttAdapter = {
  async transcribeAudio({ audio, mimeType, durationMs }) {
    const config = getSttConfig();
    const format = AUDIO_FORMATS[baseMimeType(mimeType)] ?? "webm";
    const attemptedProviders: SttRoutingProviderId[] = [];
    const errors: string[] = [];
    let requests = 0;
    let lastError: unknown;

    // One request per candidate attempt; a failed provider is skipped immediately instead of retried.
    for (const candidate of STT_CHAIN) {
      if (!attemptedProviders.includes(candidate.provider)) {
        attemptedProviders.push(candidate.provider);
      }
      const attempts = Math.max(1, Math.floor(candidate.attempts));
      for (let attempt = 0; attempt < attempts; attempt++) {
        requests++;
        try {
          const result = await transcribeCandidateOnce(config, candidate, audio, format, durationMs);
          return {
            ...result,
            requests,
            attemptedProviders: [...attemptedProviders],
            errors: [...errors],
          };
        } catch (error) {
          lastError = error;
          const label = sttErrorLabel(error);
          errors.push(label);
          const meta = extractErrorMeta(error);
          recordError({
            source: "stt",
            stage: "speechToText",
            code: label,
            message: meta.message,
            severity: "warn",
            details: {
              ...meta.details,
              model: candidate.model.id,
              provider: candidate.provider,
              attempt: attempt + 1,
              attempts,
            },
          });
        }
      }
    }

    const finalError = lastError ?? new AdapterError("stt_failed", "No STT provider succeeded");
    const finalMeta = extractErrorMeta(finalError);
    recordError({
      source: "stt",
      stage: "speechToText",
      code: "stt_failed",
      message: finalMeta.message,
      severity: "error",
      details: {
        ...finalMeta.details,
        attemptedProviders,
        requests,
        errors,
      },
    });
    throw finalError;
  },
};
