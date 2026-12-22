import { hasLetters } from "../lib/cleaner/helpers";
import {
  ALLOWED_AUDIO_MIME_TYPES,
  MAX_AUDIO_BYTES,
  MAX_AUDIO_DURATION_MS,
  MAX_TEXT_LENGTH,
} from "./config";

export type InputValidationResult =
  | { ok: true; value: string }
  | { ok: false; code: string; message: string };

export function validateTextInput(raw: unknown): InputValidationResult {
  if (typeof raw !== "string") {
    return { ok: false, code: "invalid_text", message: "Введите текст" };
  }
  const trimmed = raw.trim();
  if (!trimmed || !hasLetters(trimmed)) {
    return { ok: false, code: "invalid_text", message: "Введите текст" };
  }
  if (trimmed.length > MAX_TEXT_LENGTH) {
    return { ok: false, code: "invalid_text", message: "Слишком длинная запись" };
  }
  return { ok: true, value: raw };
}

export function isAllowedAudioMime(mimeType: string): boolean {
  const base = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  return (ALLOWED_AUDIO_MIME_TYPES as readonly string[]).includes(base);
}

export function validateAudioMeta(input: {
  mimeType: string;
  size: number;
  durationMs?: number;
}): { ok: true } | { ok: false; code: string; message: string } {
  if (!isAllowedAudioMime(input.mimeType)) {
    return { ok: false, code: "invalid_audio", message: "Неподдерживаемый формат" };
  }
  if (input.size <= 0 || input.size > MAX_AUDIO_BYTES) {
    return { ok: false, code: "invalid_audio", message: "Слишком длинная запись" };
  }
  if (input.durationMs !== undefined) {
    if (!Number.isFinite(input.durationMs) || input.durationMs <= 0) {
      return { ok: false, code: "invalid_audio", message: "Некорректная длительность записи" };
    }
    if (input.durationMs > MAX_AUDIO_DURATION_MS) {
      return { ok: false, code: "invalid_audio", message: "Слишком длинная запись" };
    }
  }
  return { ok: true };
}
