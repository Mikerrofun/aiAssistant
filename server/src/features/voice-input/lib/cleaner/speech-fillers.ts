import { escapeRegExp } from "./helpers";

export const FILLERS_ALWAYS = [
  "эээ",
  "э-э-э",
  "э-э",
  "ммм",
  "эм",
  "хм",
  "гм",
  "эх",
  "ну-у-у",
  "ну-у",
  "вот",
  "ааа",
  "амм",
  "ам",
  "угу",
  "ага",
  "мгм",
] as const;

export const FILLERS_MULTIWORD_ANYWHERE = [
  "как говорится",
  "так сказать",
  "скажем так",
  "как бы",
  "собственно говоря",
  "короче говоря",
  "прям скажем",
  "к слову сказать",
  "такой типа",
  "ну просто",
] as const;

export const FILLERS_POSITIONAL = [
  "в общем-то",
  "в общем",
  "это самое",
  "в принципе",
  "по сути",
  "по факту",
  "в целом",
  "на самом деле",
  "грубо говоря",
  "честно говоря",
  "откровенно говоря",
  "стало быть",
  "короче",
  "собственно",
  "значит",
  "блин",
  "типа",
  "слушай",
  "понимаешь",
  "знаешь",
  "видишь ли",
  "жесть",
  "капец",
  "пипец",
  "прикинь",
  "как его",
  "походу",
  "в смысле",
  "наверное",
  "честное слово",
  "ну вот",
  "ну",
] as const;

export const FILLERS_KEEP = [
  "то есть",
  "например",
  "кстати",
  "вообще",
  "просто",
  "прям",
  "прямо",
] as const;

function byLengthDesc(a: string, b: string): number {
  return b.length - a.length;
}

export function buildAlwaysFillersRegex(): RegExp {
  const alternatives = [...FILLERS_ALWAYS].sort(byLengthDesc).map(escapeRegExp);
  return new RegExp(
    `(?<![\\p{L}\\p{N}_])(?:${alternatives.join("|")})(?![\\p{L}\\p{N}_])(?:[ \\t]*,)?[ \\t]*`,
    "giu",
  );
}

export function phraseSource(phrase: string): string {
  const escaped = escapeRegExp(phrase).replace(/\s+/g, "[ \\t]+");
  if (phrase === "ну") {
    return `ну(?![ \\t]+и(?![\\p{L}\\p{N}_]))`;
  }
  return escaped;
}

export function buildPhraseRegex(phrases: readonly string[], flags = "giu"): RegExp {
  const sorted = [...phrases].sort(byLengthDesc).map(phraseSource);
  return new RegExp(
    `(?<![\\p{L}\\p{N}_])(?:${sorted.join("|")})(?![\\p{L}\\p{N}_])`,
    flags,
  );
}

export function buildPositionalAlternation(): string {
  return [...FILLERS_POSITIONAL].sort(byLengthDesc).map(phraseSource).join("|");
}

export function buildMultiwordAlternation(): string {
  return [...FILLERS_MULTIWORD_ANYWHERE].sort(byLengthDesc).map(phraseSource).join("|");
}
