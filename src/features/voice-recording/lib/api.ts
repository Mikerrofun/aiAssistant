export type TranscriptRun = {
  id: string;
  text: string;
  createdAt: string;
};

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

const DEFAULT_API_URL = "http://localhost:4000";

export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  return (configured || DEFAULT_API_URL).replace(/\/+$/, "");
}

function errorMessageFor(code: string, status: number, serverMessage?: string): string {
  if (code === "stt_failed") return "Не удалось распознать, попробуйте ещё раз";
  if (code === "empty_transcript" || code === "empty_text") return "Не удалось распознать речь";
  if (code === "run_not_found") return "Транскрипт не найден";
  if (status === 400) {
    return serverMessage || "Проверьте запись и попробуйте ещё раз";
  }
  if (status === 0) return "Не удалось связаться с сервером. Попробуйте ещё раз";
  if (status >= 500) return "Сервис временно недоступен";
  return serverMessage || "Что-то пошло не так. Попробуйте ещё раз";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, init);
  } catch {
    throw new ApiError("network_error", 0, errorMessageFor("network_error", 0));
  }

  if (response.ok) {
    return (await response.json()) as T;
  }

  let code = "request_failed";
  let serverMessage: string | undefined;
  try {
    const body = (await response.json()) as { error?: { code?: string; message?: string } };
    if (body.error?.code) code = body.error.code;
    if (body.error?.message) serverMessage = body.error.message;
  } catch {
    // The server may respond without JSON (proxy / gateway errors).
  }

  throw new ApiError(code, response.status, errorMessageFor(code, response.status, serverMessage));
}

export async function submitVoiceRecording(blob: Blob, durationMs?: number): Promise<TranscriptRun> {
  const form = new FormData();
  const baseMime = blob.type.split(";")[0] || "audio/webm";
  const extension = baseMime.includes("ogg")
    ? "ogg"
    : baseMime.includes("mp4")
      ? "mp4"
      : baseMime.includes("wav")
        ? "wav"
        : baseMime.includes("mpeg")
          ? "mp3"
          : "webm";
  form.append("audio", blob, `recording.${extension}`);

  if (typeof durationMs === "number" && Number.isFinite(durationMs) && durationMs > 0) {
    form.append("durationMs", String(Math.round(durationMs)));
  }

  return request<TranscriptRun>("/api/voice/transcriptions", {
    method: "POST",
    body: form,
  });
}

export async function submitTextInput(text: string): Promise<TranscriptRun> {
  return request<TranscriptRun>("/api/assistant/text-inputs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
}

export async function fetchRuns(limit = 50): Promise<TranscriptRun[]> {
  const result = await request<{ runs: TranscriptRun[] }>(`/api/assistant/runs?limit=${limit}`);
  return result.runs;
}

export async function fetchRun(id: string): Promise<TranscriptRun> {
  const result = await request<{ run: TranscriptRun }>(`/api/assistant/runs/${encodeURIComponent(id)}`);
  return result.run;
}
