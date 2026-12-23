export type TextRange = { start: number; end: number };

const PROTECTED_PATTERN_SOURCES = [
  String.raw`https?:\/\/[^\s]+`,
  String.raw`www\.[^\s]+`,
  String.raw`[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}`,
  String.raw`(?:[A-Za-z0-9-]+\.)+(?:ru|com|org|net|io|dev|app|me|info|biz|co|ai|su|рф|local|gov|edu)(?![A-Za-z0-9-])`,
  String.raw`(?:\/|~\/|\.{1,2}\/|[A-Za-z]:\\)(?:[\w.-]+\/)*[\w.-]+`,
];

function buildGlobalProtectedRegexes(): RegExp[] {
  return [
    new RegExp(PROTECTED_PATTERN_SOURCES[0], "gi"),
    new RegExp(PROTECTED_PATTERN_SOURCES[1], "gi"),
    new RegExp(PROTECTED_PATTERN_SOURCES[2], "g"),
    new RegExp(PROTECTED_PATTERN_SOURCES[3], "giu"),
    new RegExp(PROTECTED_PATTERN_SOURCES[4], "g"),
  ];
}

export function findProtectedRanges(text: string): TextRange[] {
  const ranges: TextRange[] = [];

  for (const regex of buildGlobalProtectedRegexes()) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      if (match[0].length === 0) {
        regex.lastIndex++;
        continue;
      }
      ranges.push({ start: match.index, end: match.index + match[0].length });
    }
  }

  ranges.sort((a, b) => a.start - b.start || a.end - b.end);

  const merged: TextRange[] = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) {
      last.end = Math.max(last.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

export function overlapsProtected(start: number, end: number, ranges: TextRange[]): boolean {
  return ranges.some((range) => start < range.end && end > range.start);
}

export function isProtectedToken(token: string): boolean {
  return PROTECTED_PATTERN_SOURCES.some((source) => new RegExp(`^(?:${source})$`, "iu").test(token));
}

export function transformOutsideProtected(text: string, transform: (segment: string) => string): string {
  const ranges = findProtectedRanges(text);
  if (ranges.length === 0) return transform(text);

  let result = "";
  let cursor = 0;
  for (const range of ranges) {
    if (range.start > cursor) {
      result += transform(text.slice(cursor, range.start));
    }
    result += text.slice(range.start, range.end);
    cursor = range.end;
  }
  if (cursor < text.length) {
    result += transform(text.slice(cursor));
  }
  return result;
}

export type WordToken = { value: string; start: number; end: number };

export function tokenizeWords(text: string): WordToken[] {
  const tokens: WordToken[] = [];
  const regex = /[\p{L}\p{N}_-]+/gu;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    tokens.push({ value: match[0], start: match.index, end: match.index + match[0].length });
  }
  return tokens;
}

export function replaceTokens(
  text: string,
  tokens: WordToken[],
  replacer: (token: WordToken, index: number) => string,
): string {
  let result = text;
  for (let index = tokens.length - 1; index >= 0; index--) {
    const token = tokens[index];
    const replacement = replacer(token, index);
    if (replacement !== token.value) {
      result = result.slice(0, token.start) + replacement + result.slice(token.end);
    }
  }
  return result;
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export type TextEdit = { start: number; end: number; replacement: string };

export function snapshotMatch(match: RegExpExecArray, index = match.index): RegExpExecArray {
  const copy = Array.from(match) as unknown as RegExpExecArray;
  copy.index = index;
  copy.input = match.input;
  copy.groups = match.groups;
  return copy;
}

export function filterProtectedMatches(
  text: string,
  matches: readonly RegExpExecArray[],
): RegExpExecArray[] {
  const ranges = findProtectedRanges(text);
  if (ranges.length === 0) return [...matches];
  return matches.filter((match) => !overlapsProtected(match.index, match.index + match[0].length, ranges));
}

export function collectMatchEdits(
  text: string,
  matches: readonly RegExpExecArray[],
  replacer: (match: RegExpExecArray) => string,
): TextEdit[] {
  const ordered = [...matches].sort((a, b) => b.index - a.index);
  const editsDescending: TextEdit[] = [];
  let cursor = text.length;

  for (const match of ordered) {
    if (match[0].length === 0) continue;
    const start = match.index;
    const end = start + match[0].length;
    if (start < 0 || end > cursor) continue;
    const replacement = replacer(match);
    if (replacement !== match[0]) {
      editsDescending.push({ start, end, replacement });
    }
    cursor = start;
  }

  return editsDescending.reverse();
}

export function applyTextEdits(text: string, edits: readonly TextEdit[]): string {
  let result = text;
  for (let index = edits.length - 1; index >= 0; index--) {
    const edit = edits[index];
    result = result.slice(0, edit.start) + edit.replacement + result.slice(edit.end);
  }
  return result;
}

export function applyMatchesReverse(
  text: string,
  matches: readonly RegExpExecArray[],
  replacer: (match: RegExpExecArray) => string,
): string {
  return applyTextEdits(text, collectMatchEdits(text, matches, replacer));
}

export function rebaseMatches(
  matches: readonly RegExpExecArray[],
  edits: readonly TextEdit[],
): RegExpExecArray[] | null {
  if (edits.length === 0) return [...matches];
  const rebased: RegExpExecArray[] = [];

  for (const match of matches) {
    const start = match.index;
    const end = start + match[0].length;
    if (edits.some((edit) => edit.start < end && edit.end > start)) return null;

    let delta = 0;
    for (const edit of edits) {
      if (edit.end <= start) {
        delta += edit.replacement.length - (edit.end - edit.start);
      } else {
        break;
      }
    }
    rebased.push(snapshotMatch(match, start + delta));
  }

  return rebased;
}

export const CYRILLIC_LETTER = /[А-Яа-яЁё]/;
export const LATIN_LETTER = /[A-Za-z]/;

export function hasLetters(text: string): boolean {
  return /\p{L}/u.test(text);
}

export function isAllCapsWord(word: string): boolean {
  return word.length >= 2 && word === word.toUpperCase() && word !== word.toLowerCase();
}

export function countLetters(text: string): { total: number; cyrillic: number } {
  let total = 0;
  let cyrillic = 0;
  for (const char of text) {
    if (/\p{L}/u.test(char)) {
      total++;
      if (CYRILLIC_LETTER.test(char)) cyrillic++;
    }
  }
  return { total, cyrillic };
}

export function capitalizeFirstLetter(value: string): string {
  return value.replace(/^([а-яёa-z])/, (char) => char.toUpperCase());
}

export function previewSample(value: string, maxLength = 60): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength)}…` : normalized;
}
