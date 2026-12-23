import {
  applyMatchesReverse,
  capitalizeFirstLetter,
  escapeRegExp,
  filterProtectedMatches,
  isAllCapsWord,
  transformOutsideProtected,
} from "./helpers";
import {
  FILLERS_ALWAYS,
  FILLERS_MULTIWORD_ANYWHERE,
  FILLERS_POSITIONAL,
  buildAlwaysFillersRegex,
  buildMultiwordAlternation,
  buildPositionalAlternation,
} from "./speech-fillers";

function byLengthDesc(a: string, b: string): number {
  return b.length - a.length;
}

export function sFillersAlwaysReplacement(): string {
  return "";
}

export function sFillersAlways(text: string, cachedMatches?: RegExpExecArray[]): string {
  if (cachedMatches) {
    const matches = filterProtectedMatches(text, cachedMatches);
    return applyMatchesReverse(text, matches, sFillersAlwaysReplacement);
  }
  const regex = buildAlwaysFillersRegex();
  return transformOutsideProtected(text, (segment) => segment.replace(regex, ""));
}

function buildMultiwordRemovalRegex(): RegExp {
  const alternatives = [...FILLERS_MULTIWORD_ANYWHERE].sort(byLengthDesc).map(escapeRegExp);
  return new RegExp(
    `([ \\t]*,[ \\t]*)?(?<![\\p{L}\\p{N}_])(?:${alternatives.join("|")})(?![\\p{L}\\p{N}_])(?:([ \\t]*,[ \\t]*)|[ \\t]*)?`,
    "giu",
  );
}

export function sFillersDelimited(text: string): string {
  const multiwordRegex = buildMultiwordRemovalRegex();
  const positional = buildPositionalAlternation();

  return transformOutsideProtected(text, (segment) => {
    let current = segment.replace(
      multiwordRegex,
      (_match, leadingComma?: string, trailingComma?: string) => {
        if (leadingComma && trailingComma) return " ";
        return "";
      },
    );

    current = current.replace(
      new RegExp(`([—–])[ \\t]*(?:${positional})[ \\t]*[—–][ \\t]*`, "giu"),
      "$1 ",
    );

    current = current.replace(
      new RegExp(`[ \\t]*,[ \\t]*(?:${positional})[ \\t]*,[ \\t]*`, "giu"),
      " ",
    );

    current = current.replace(
      new RegExp(`(^|[.!?…][ \\t]*|\\n[ \\t]*)(?:${positional})(?:[ \\t]*,[ \\t]*|[ \\t]+)([а-яёА-ЯЁ])`, "gimu"),
      (_match, prefix: string, next: string) => `${prefix}${capitalizeFirstLetter(next)}`,
    );

    current = current.replace(
      new RegExp(`[ \\t]*,[ \\t]*(?:${positional})(?=[ \\t]*(?:[.!?…]|$))`, "gimu"),
      "",
    );

    return current;
  });
}

export function sElongated(text: string): string {
  return transformOutsideProtected(text, (segment) => {
    let current = segment.replace(
      /(?<![\p{L}\p{N}_])([А-Яа-яЁёA-Za-z]{2,})(?:-([А-Яа-яЁёA-Za-z]))(?:-\2)*(?![\p{L}\p{N}_])/gu,
      (match, word: string, repeat: string) => {
        if (isAllCapsWord(word)) return match;
        if (repeat.toLowerCase() === word.slice(-1).toLowerCase()) return word;
        return match;
      },
    );

    current = current.replace(/[А-Яа-яЁёA-Za-z]+/g, (word) => {
      if (isAllCapsWord(word)) return word;
      return word.replace(/([А-Яа-яЁёA-Za-z])\1{2,}/g, "$1");
    });

    return current;
  });
}

export function sPunctFix(text: string): string {
  return text
    .replace(/,[ \t]*,/g, ",")
    .replace(/^[ \t]*,[ \t]*/gm, "")
    .replace(/([.!?…][ \t]+)([а-яё])/g, (_match, prefix: string, letter: string) => {
      return `${prefix}${letter.toUpperCase()}`;
    })
    .replace(/(^|[\s(—–])(И|А|Но),[ \t]+/g, "$1$2 ");
}

export { FILLERS_ALWAYS, FILLERS_POSITIONAL, FILLERS_MULTIWORD_ANYWHERE, buildMultiwordAlternation, buildPositionalAlternation };
