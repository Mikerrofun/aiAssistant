import {
  DASH_FALSE_START_SOURCE,
  COMMA_FALSE_START_SOURCE,
  FRAGMENT_FALSE_START_SOURCE,
  HANGING_PREPOSITIONS,
  REPEATED_WORD_EXCEPTIONS,
} from "../cleaner/defects";
import { PAGE_NUMBER_LINE_REGEX } from "../cleaner/file-artifacts";
import {
  countLetters,
  findProtectedRanges,
  isAllCapsWord,
  overlapsProtected,
  previewSample,
  snapshotMatch,
  tokenizeWords,
} from "../cleaner/helpers";
import {
  buildAlwaysFillersRegex,
  buildMultiwordAlternation,
  buildPositionalAlternation,
} from "../cleaner/speech-fillers";

import { MAX_REMOVED_RATIO } from "./config";
import type { ValidationReport, ValidationViolation } from "./types";

export type { ValidationReport, ValidationViolation } from "./types";

type ScanResult = { count: number; samples: string[]; matches: RegExpExecArray[] };

function scan(
  text: string,
  regex: RegExp,
  sample?: (match: RegExpExecArray) => string,
  accept?: (match: RegExpExecArray) => boolean,
): ScanResult {
  const globalRegex = regex.global ? regex : new RegExp(regex.source, `${regex.flags}g`);
  globalRegex.lastIndex = 0;
  const samples: string[] = [];
  const matches: RegExpExecArray[] = [];
  let match: RegExpExecArray | null;
  while ((match = globalRegex.exec(text)) !== null) {
    if (match[0].length === 0) {
      globalRegex.lastIndex++;
      continue;
    }
    if (accept && !accept(match)) continue;
    matches.push(snapshotMatch(match));
    if (samples.length < 3) {
      samples.push(previewSample(sample ? sample(match) : match[0]));
    }
  }
  return { count: matches.length, samples, matches };
}

function lineAt(text: string, index: number): string {
  const start = text.lastIndexOf("\n", Math.max(0, index - 1)) + 1;
  const rawEnd = text.indexOf("\n", index);
  const end = rawEnd === -1 ? text.length : rawEnd;
  return text.slice(start, end);
}

function emptyResult(): ScanResult {
  return { count: 0, samples: [], matches: [] };
}

function mergeResults(...results: ScanResult[]): ScanResult {
  const samples: string[] = [];
  const matches: RegExpExecArray[] = [];
  let count = 0;
  for (const result of results) {
    count += result.count;
    matches.push(...result.matches);
    for (const sample of result.samples) {
      if (samples.length < 3) samples.push(sample);
    }
  }
  return { count, samples, matches };
}

export function validate(text: string, options: { sourceLength?: number } = {}): ValidationReport {
  const violations: ValidationViolation[] = [];
  const protectedRanges = findProtectedRanges(text);

  const push = (
    criterion: string,
    result: ScanResult,
    fixable: boolean,
    severity: "error" | "warning",
    matchesByRule?: Record<string, RegExpExecArray[]>,
  ) => {
    if (result.count === 0) return;
    violations.push({
      criterion,
      count: result.count,
      samples: result.samples,
      fixable,
      severity,
      matches: result.matches,
      ...(matchesByRule ? { matchesByRule } : {}),
    });
  };

  push(
    "V1",
    mergeResults(
      scan(text, /<[^>\n]{0,200}>/g),
      scan(text, /&(?:[a-z]+|#\d+|#x[0-9a-f]+);/gi),
    ),
    true,
    "error",
  );

  push(
    "V2",
    scan(text, /[ \t]+$/gm, (match) => lineAt(text, match.index) || "пробел в конце строки"),
    true,
    "error",
  );

  push(
    "V3",
    scan(text, /^[ \t]+/gm, (match) => lineAt(text, match.index) || "пробел в начале строки"),
    true,
    "error",
  );

  push("V4", scan(text, /\n{3,}/g, () => "пустые строки подряд"), true, "error");
  push("V5", scan(text, /[ \t]{2,}/g), true, "error");
  push("V6", scan(text, /\uFFFD/g), true, "error");
  push("V7", scan(text, /[\u200B-\u200D\u2060\uFEFF\u00AD\u00A0\u202F\u2007\u180E]/g), true, "error");

  const mixedScriptSamples: string[] = [];
  for (const token of tokenizeWords(text)) {
    if (overlapsProtected(token.start, token.end, protectedRanges)) continue;
    const hasCyrillic = /[А-Яа-яЁё]/.test(token.value);
    const hasLatin = /[A-Za-z]/.test(token.value);
    if (hasCyrillic && hasLatin && mixedScriptSamples.length < 3) {
      mixedScriptSamples.push(previewSample(token.value));
    }
  }
  push(
    "V8",
    {
      count: tokenizeWords(text).filter((token) => {
        if (overlapsProtected(token.start, token.end, protectedRanges)) return false;
        return /[А-Яа-яЁё]/.test(token.value) && /[A-Za-z]/.test(token.value);
      }).length,
      samples: mixedScriptSamples,
      matches: [],
    },
    true,
    "error",
  );

  {
    const lines = text.split("\n");
    let count = 0;
    const samples: string[] = [];
    for (let index = 0; index < lines.length - 1; index++) {
      const match = lines[index].trim().match(/([А-Яа-яЁёA-Za-z]+)$/);
      const lastWord = match?.[1] ?? "";
      if (!lastWord || !HANGING_PREPOSITIONS.has(lastWord.toLowerCase())) continue;
      if (lines[index + 1].trim().length === 0) continue;
      count++;
      if (samples.length < 3) samples.push(previewSample(lines[index]));
    }
    push("V9", { count, samples, matches: [] }, true, "error");
  }

  {
    const punct = scan(text, /[ \t]+[.,;:!?]/g);
    const slashRegex = /(?<=[\p{L}\p{N}])[ \t]+\/[ \t]*(?=[\p{L}\p{N}])/gu;
    let slashCount = 0;
    const slashSamples: string[] = [];
    let slashMatch: RegExpExecArray | null;
    while ((slashMatch = slashRegex.exec(text)) !== null) {
      if (overlapsProtected(slashMatch.index, slashMatch.index + slashMatch[0].length, protectedRanges)) {
        continue;
      }
      slashCount++;
      if (slashSamples.length < 3) slashSamples.push(previewSample(slashMatch[0]));
    }
    push(
      "V10",
      mergeResults(punct, { count: slashCount, samples: slashSamples, matches: [] }),
      true,
      "error",
    );
  }

  {
    const fillers = scan(
      text,
      buildAlwaysFillersRegex(),
      undefined,
      (match) =>
        !overlapsProtected(match.index, match.index + match[0].length, protectedRanges),
    );
    push("V11", fillers, true, "error", { "s-fillers-always": fillers.matches });
  }

  {
    const positional = buildPositionalAlternation();
    const multiword = buildMultiwordAlternation();
    const results = [
      scan(text, new RegExp(`(?:^|[.!?…]\\s*|\\n[ \\t]*)(?:${positional})[ \\t]*,`, "giu")),
      scan(text, new RegExp(`,[ \\t]*(?:${positional})[ \\t]*,`, "giu")),
      scan(text, new RegExp(`[—–][ \\t]*(?:${positional})[ \\t]*[—–]`, "giu")),
      scan(text, new RegExp(`(?:,[ \\t]*|\\s+)(?:${positional})(?=[ \\t]*(?:[.!?…]|$))`, "gimu")),
      scan(text, new RegExp(`(?<![\\p{L}\\p{N}_])(?:${multiword})(?![\\p{L}\\p{N}_])`, "giu")),
    ];
    push("V12", mergeResults(...results), true, "error");
  }

  {
    const acceptRepeated = (match: RegExpExecArray) =>
      !overlapsProtected(match.index, match.index + match[0].length, protectedRanges);
    const hyphen = scan(
      text,
      /(?<![\p{L}\p{N}_])([А-Яа-яЁёA-Za-z]+)-\1(?![\p{L}\p{N}_])/giu,
      undefined,
      (match) =>
        acceptRepeated(match) && !REPEATED_WORD_EXCEPTIONS.has(match[1].toLowerCase()),
    );
    const daRepeat = scan(
      text,
      /(?<![\p{L}\p{N}_])([А-Яа-яЁёA-Za-z]+)[ \t]*,[ \t]*да[ \t]*,[ \t]*\1(?![\p{L}\p{N}_])/giu,
      undefined,
      acceptRepeated,
    );
    const spaced = scan(
      text,
      /(?<![\p{L}\p{N}_])([А-Яа-яЁёA-Za-z]+)(?:[ \t]+|[ \t]*,[ \t]*)\1(?![\p{L}\p{N}_])/giu,
      undefined,
      acceptRepeated,
    );
    const repeated = mergeResults(hyphen, daRepeat, spaced);
    push("V13", repeated, true, "error", { "d-repeated-words": repeated.matches });
  }

  push(
    "V14",
    mergeResults(
      scan(text, /(?<![\p{L}\p{N}_])([A-Za-zА-Яа-яЁё]{2,5})(?:-\1)+-/giu),
      scan(text, /(?<![\p{L}\p{N}_])[A-Za-zА-Яа-яЁё]{1,3}-[ \t]*$/gmu),
    ),
    true,
    "error",
  );

  {
    let pageCount = 0;
    const samples: string[] = [];
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (trimmed && PAGE_NUMBER_LINE_REGEX.test(trimmed)) {
        pageCount++;
        if (samples.length < 3) samples.push(previewSample(trimmed));
      }
    }
    const separatorCount = scan(text, /^[ \t]*([-*•—_=])\1{2,}[ \t]*$/gm);
    push(
      "V15",
      mergeResults({ count: pageCount, samples, matches: [] }, separatorCount),
      true,
      "error",
      { "d-empty-markers": separatorCount.matches },
    );
  }

  if (!/\p{L}/u.test(text)) {
    push(
      "V16",
      { count: 1, samples: text.trim() ? [previewSample(text)] : [], matches: [] },
      false,
      "error",
    );
  }

  {
    const { total, cyrillic } = countLetters(text);
    const ratio = total > 0 ? cyrillic / total : 0;
    if (ratio < 0.5) {
      push(
        "V17",
        {
          count: 1,
          samples: [total > 0 ? `доля кириллицы ${Math.round(ratio * 100)}%` : "нет букв"],
          matches: [],
        },
        false,
        "warning",
      );
    }
  }

  {
    const sourceLength = options.sourceLength;
    if (sourceLength !== undefined && sourceLength > 0) {
      const removedRatio = 1 - text.length / sourceLength;
      if (removedRatio > MAX_REMOVED_RATIO) {
        push(
          "V18",
          {
            count: 1,
            samples: [`удалено ${Math.round(removedRatio * 100)}%`],
            matches: [],
          },
          false,
          "warning",
        );
      }
    }
  }

  {
    const acceptFalseStart = (match: RegExpExecArray) =>
      !overlapsProtected(match.index, match.index + match[0].length, protectedRanges);
    const dash = scan(text, new RegExp(DASH_FALSE_START_SOURCE, "g"), undefined, acceptFalseStart);
    const comma = scan(
      text,
      new RegExp(COMMA_FALSE_START_SOURCE, "g"),
      undefined,
      acceptFalseStart,
    );
    const fragment = scan(
      text,
      new RegExp(FRAGMENT_FALSE_START_SOURCE, "gu"),
      undefined,
      acceptFalseStart,
    );
    push("V19", mergeResults(dash, comma, fragment), true, "error", {
      "d-false-start-dash": dash.matches,
      "d-false-start-comma": comma.matches,
      "d-false-start-fragment": fragment.matches,
    });
  }

  {
    let stretchCount = 0;
    const samples: string[] = [];
    const hyphenStretch = /(?<![\p{L}\p{N}_])([А-Яа-яЁёA-Za-z]{2,})-([А-Яа-яЁёA-Za-z])(?:-\2)+(?![\p{L}\p{N}_])/gu;
    let match: RegExpExecArray | null;
    while ((match = hyphenStretch.exec(text)) !== null) {
      if (isAllCapsWord(match[1])) continue;
      stretchCount++;
      if (samples.length < 3) samples.push(previewSample(match[0]));
    }
    for (const token of tokenizeWords(text)) {
      if (isAllCapsWord(token.value)) continue;
      const repeated = token.value.match(/([А-Яа-яЁёA-Za-z])\1{2,}/);
      if (repeated) {
        stretchCount++;
        if (samples.length < 3) samples.push(previewSample(token.value));
      }
    }
    push("V20", { count: stretchCount, samples, matches: [] }, true, "error");
  }

  push(
    "V22",
    mergeResults(
      scan(text, /\.{3,},/g),
      scan(text, /[—–],/g),
      scan(text, /…,/g),
      scan(text, /\.{6,}|\.{3,}[ \t]+\.{3,}|…[ \t]*(?:…|\.{3,})/g),
      scan(text, /\p{L}(?:\.{3,}|…)[ \t]+\p{L}/gu),
    ),
    true,
    "error",
  );

  return {
    ok: violations.every((violation) => violation.severity !== "error"),
    violations,
  };
}

export function hasViolation(report: ValidationReport, criterion: string): boolean {
  return report.violations.some((violation) => violation.criterion === criterion);
}

export { emptyResult };
