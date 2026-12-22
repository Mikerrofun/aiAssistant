import type { TranscriptGuardResult } from "../types";
import {
  MAX_TRANSCRIPT_LENGTH_DROP_RATIO,
  MAX_UNIQUE_NUMBER_DROP_RATIO,
} from "../config";

function getUniqueNumbers(text: string): Set<string> {
  const searchable = text
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/\[[^\]]*\d+[^\]]*\]/g, " ");
  const matches = searchable.match(/\d+(?:[,. ]\d+)*/g) ?? [];
  return new Set(matches.map((value) => value.replace(/[ ,]/g, "")).filter(Boolean));
}

export function checkTranscriptGuard(before: string, after: string): TranscriptGuardResult {
  const lengthDropRatio = before.length > 0
    ? Math.max(0, (before.length - after.length) / before.length)
    : 0;
  const beforeNumbers = getUniqueNumbers(before);
  const afterNumbers = getUniqueNumbers(after);
  const missingNumbers = [...beforeNumbers].filter((value) => !afterNumbers.has(value));
  const numberDropRatio = beforeNumbers.size > 0 ? missingNumbers.length / beforeNumbers.size : 0;
  const errors: string[] = [];

  if (lengthDropRatio > MAX_TRANSCRIPT_LENGTH_DROP_RATIO) {
    errors.push(
      `За одну обработку удалено ${(lengthDropRatio * 100).toFixed(1)}% текста; допустимо не больше ${MAX_TRANSCRIPT_LENGTH_DROP_RATIO * 100}%.`,
    );
  }
  if (numberDropRatio > MAX_UNIQUE_NUMBER_DROP_RATIO) {
    errors.push(
      `Потеряно ${missingNumbers.length} из ${beforeNumbers.size} уникальных числовых фактов; допустимо не больше ${MAX_UNIQUE_NUMBER_DROP_RATIO * 100}%.`,
    );
  }

  return { ok: errors.length === 0, errors, lengthDropRatio, missingNumbers };
}
