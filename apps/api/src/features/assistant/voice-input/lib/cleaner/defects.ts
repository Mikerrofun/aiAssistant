import {
  LATIN_LETTER,
  CYRILLIC_LETTER,
  applyMatchesReverse,
  filterProtectedMatches,
  findProtectedRanges,
  overlapsProtected,
  replaceTokens,
  tokenizeWords,
  transformOutsideProtected,
} from "./helpers";

const LAT_TO_CYR: Record<string, string> = {
  a: "а",
  e: "е",
  o: "о",
  p: "р",
  c: "с",
  x: "х",
  y: "у",
  k: "к",
  m: "м",
  t: "т",
  h: "н",
  b: "в",
  A: "А",
  B: "В",
  C: "С",
  E: "Е",
  H: "Н",
  K: "К",
  M: "М",
  O: "О",
  P: "Р",
  T: "Т",
  X: "Х",
  Y: "У",
};

const CYR_TO_LAT: Record<string, string> = {
  а: "a",
  е: "e",
  о: "o",
  р: "p",
  с: "c",
  х: "x",
  у: "y",
  к: "k",
  м: "m",
  т: "t",
  н: "h",
  в: "b",
  А: "A",
  В: "B",
  С: "C",
  Е: "E",
  Н: "H",
  К: "K",
  М: "M",
  О: "O",
  Р: "P",
  Т: "T",
  Х: "X",
  У: "Y",
};

export const HANGING_PREPOSITIONS = new Set([
  "в",
  "на",
  "с",
  "к",
  "о",
  "у",
  "из",
  "до",
  "для",
  "от",
  "по",
  "за",
  "без",
  "под",
  "над",
  "об",
  "при",
  "через",
  "про",
]);

export const REPEATED_WORD_EXCEPTIONS = new Set(["очень", "чуть", "еле"]);

function countLetterScripts(value: string): { cyrillic: number; latin: number } {
  let cyrillic = 0;
  let latin = 0;
  for (const char of value) {
    if (CYRILLIC_LETTER.test(char)) cyrillic++;
    else if (LATIN_LETTER.test(char)) latin++;
  }
  return { cyrillic, latin };
}

export function dHomoglyphs(text: string): string {
  const ranges = findProtectedRanges(text);
  const tokens = tokenizeWords(text);

  return replaceTokens(text, tokens, (token) => {
    if (overlapsProtected(token.start, token.end, ranges)) return token.value;
    const { cyrillic, latin } = countLetterScripts(token.value);
    if (cyrillic === 0 || latin === 0 || cyrillic === latin) return token.value;

    const map = cyrillic > latin ? LAT_TO_CYR : CYR_TO_LAT;
    return [...token.value].map((char) => map[char] ?? char).join("");
  });
}

export function dGlue(text: string): string {
  return transformOutsideProtected(text, (segment) =>
    segment
      .replace(/([А-Яа-яЁё])(?=[A-Za-z])/g, "$1 ")
      .replace(/([A-Za-z])(?=[А-Яа-яЁё])/g, "$1 "),
  );
}

export function dTruncated(text: string): string {
  return transformOutsideProtected(text, (segment) =>
    segment
      .replace(
        /(?<![\p{L}\p{N}_])([А-Яа-яЁёA-Za-z]{1,12})-[ \t]+([А-Яа-яЁёA-Za-z]+)/gu,
        (match, left: string, right: string) => {
          if (right.length > left.length && right.toLowerCase().startsWith(left.toLowerCase())) {
            return right;
          }
          return `${left}-${right}`;
        },
      )
      .replace(/(?<![\p{L}\p{N}_])[А-Яа-яЁёA-Za-z]{1,3}-[ \t]*$/gmu, ""),
  );
}

const CANCEL_WORD = "(?:нет|не|точнее|вернее|то есть)";

export const DASH_FALSE_START_SOURCE = `(^|[.!?…]\\s+)(?:[а-яё]+(?:\\s+[а-яё]+){0,2})\\s*[—–]\\s*${CANCEL_WORD}[,\\s]+`;
export const COMMA_FALSE_START_SOURCE = `(^|[.!?…]\\s+)(?:[а-яё]+(?:\\s+[а-яё]+){0,2}),\\s*${CANCEL_WORD},?\\s+`;
export const FRAGMENT_FALSE_START_SOURCE = `(?:\\s+[а-яё]+){1,2}\\s*[—–]\\s*(?=[а-яё])`;

export function dFalseStartDashReplacement(match: RegExpExecArray): string {
  return match[1] ?? "";
}

export function dFalseStartDash(text: string, cachedMatches?: RegExpExecArray[]): string {
  if (cachedMatches) {
    const matches = filterProtectedMatches(text, cachedMatches);
    return applyMatchesReverse(text, matches, dFalseStartDashReplacement);
  }
  return transformOutsideProtected(text, (segment) =>
    segment.replace(new RegExp(DASH_FALSE_START_SOURCE, "g"), "$1"),
  );
}

export function dFalseStartCommaReplacement(match: RegExpExecArray): string {
  return match[1] ?? "";
}

export function dFalseStartComma(text: string, cachedMatches?: RegExpExecArray[]): string {
  if (cachedMatches) {
    const matches = filterProtectedMatches(text, cachedMatches);
    return applyMatchesReverse(text, matches, dFalseStartCommaReplacement);
  }
  return transformOutsideProtected(text, (segment) =>
    segment.replace(new RegExp(COMMA_FALSE_START_SOURCE, "g"), "$1"),
  );
}

export function dFalseStartFragmentReplacement(): string {
  return " ";
}

export function dFalseStartFragment(text: string, cachedMatches?: RegExpExecArray[]): string {
  if (cachedMatches) {
    const matches = filterProtectedMatches(text, cachedMatches);
    return applyMatchesReverse(text, matches, dFalseStartFragmentReplacement);
  }
  return transformOutsideProtected(text, (segment) =>
    segment.replace(new RegExp(FRAGMENT_FALSE_START_SOURCE, "gu"), " "),
  );
}

export function dStutter(text: string): string {
  return transformOutsideProtected(text, (segment) =>
    segment.replace(
      /(?<![\p{L}\p{N}_])([А-Яа-яЁёA-Za-z]{1,5})((?:-\1)+)(?:-([А-Яа-яЁёA-Za-z]+))?(?![\p{L}\p{N}_])/giu,
      (match, fragment: string, _repeats: string, word?: string) => {
        if (REPEATED_WORD_EXCEPTIONS.has(fragment.toLowerCase())) return match;
        if (word) {
          if (fragment.length === 1 && !word.toLowerCase().startsWith(fragment.toLowerCase())) {
            return match;
          }
          return word;
        }
        if (fragment.length < 2) return match;
        return fragment;
      },
    ),
  );
}

export function dRepeatedWordsReplacement(match: RegExpExecArray): string {
  const word = match[1] ?? match[0];
  return REPEATED_WORD_EXCEPTIONS.has(word.toLowerCase()) ? match[0] : word;
}

export function dRepeatedWords(text: string, cachedMatches?: RegExpExecArray[]): string {
  if (cachedMatches) {
    const matches = filterProtectedMatches(text, cachedMatches);
    return applyMatchesReverse(text, matches, dRepeatedWordsReplacement);
  }
  return transformOutsideProtected(text, (segment) =>
    segment
      .replace(/(?<![\p{L}\p{N}_])([А-Яа-яЁёA-Za-z]+)-\1(?![\p{L}\p{N}_])/giu, (match, word: string) =>
        REPEATED_WORD_EXCEPTIONS.has(word.toLowerCase()) ? match : word,
      )
      .replace(
        /(?<![\p{L}\p{N}_])([А-Яа-яЁёA-Za-z]+)[ \t]*,[ \t]*да[ \t]*,[ \t]*\1(?![\p{L}\p{N}_])/giu,
        "$1",
      )
      .replace(/(?<![\p{L}\p{N}_])([А-Яа-яЁёA-Za-z]+)[ \t]+\1(?![\p{L}\p{N}_])/giu, "$1")
      .replace(/(?<![\p{L}\p{N}_])([А-Яа-яЁёA-Za-z]+)[ \t]*,[ \t]*\1(?![\p{L}\p{N}_])/giu, "$1"),
  );
}

export function dEllipsis(text: string): string {
  return transformOutsideProtected(text, (segment) =>
    segment
      .replace(/(?<![\p{L}\p{N}_])([А-Яа-яЁёA-Za-z]+)\.{3,}[ \t]+\1(?![\p{L}\p{N}_])/giu, "$1")
      .replace(/^[ \t]*(?:\.{3,}|…)[ \t]*,?[ \t]*/gm, "")
      .replace(/([—–…]),[ \t]*/g, "$1 ")
      .replace(/(\p{L})\.{3,}[ \t]+(?=\p{L})/gu, "$1, ")
      .replace(/(?:\.{3,}[ \t]*){2,}/g, "..."),
  );
}

export function dHangingPrepositions(text: string): string {
  const lines = text.split("\n");
  const merged: string[] = [];

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const nextLine = index + 1 < lines.length ? lines[index + 1] : null;

    if (nextLine === null) {
      merged.push(line);
      break;
    }

    const trimmed = line.trim();
    const match = trimmed.match(/^(.*?)(?:[ \t]+)?([А-Яа-яЁёA-Za-z]+)[ \t]*$/);
    const lastWord = match?.[2] ?? "";
    const prefix = match ? (match[1] ?? "").trimEnd() : "";

    if (!lastWord || !HANGING_PREPOSITIONS.has(lastWord.toLowerCase())) {
      merged.push(line);
      continue;
    }

    const nextTrimmed = nextLine.trim();
    if (nextTrimmed && /^[а-яё]/.test(nextTrimmed)) {
      const combined = trimmed ? `${trimmed} ${nextTrimmed}` : nextTrimmed;
      merged.push(combined);
      index++;
      continue;
    }

    merged.push(prefix);
  }

  return merged.join("\n");
}

export function dPunctSpace(text: string): string {
  return transformOutsideProtected(text, (segment) =>
    segment
      .replace(/[ \t]+([.,;:!?])/g, "$1")
      .replace(/([,;:!?])(?=[А-Яа-яЁёA-Za-z])/g, "$1 "),
  );
}

export function dSlashSpace(text: string): string {
  return transformOutsideProtected(text, (segment) =>
    segment.replace(
      /([А-Яа-яЁёA-Za-z0-9])[ \t]*\/[ \t]*(?=[А-Яа-яЁёA-Za-z0-9])/g,
      "$1/",
    ),
  );
}

export function dRepeatedPunct(text: string): string {
  return text
    .replace(/,{2,}/g, ",")
    .replace(/([!?])\1+/g, "$1")
    .replace(/\.{4,}/g, "...")
    .replace(/\([ \t]*\)/g, "");
}

export function dEmptyMarkersReplacement(): string {
  return "";
}

export function dEmptyMarkers(text: string, cachedMatches?: RegExpExecArray[]): string {
  if (cachedMatches) {
    return applyMatchesReverse(text, cachedMatches, dEmptyMarkersReplacement);
  }
  return text.replace(/^[ \t]*([-*•—_=])\1{2,}[ \t]*$/gm, "");
}
