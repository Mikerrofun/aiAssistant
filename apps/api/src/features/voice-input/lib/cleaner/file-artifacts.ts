export const PAGE_NUMBER_LINE_REGEX =
  /^(?:[-—–]\s*)?(?:\d{1,4}|(?:стр(?:аница)?|page)\.?\s*\d{1,4}(?:\s*(?:из|of)\s*\d{1,4})?)(?:\s*[-—–])?$/i;

export const JOIN_HARD_WRAPS = false;

const DEHYPHENATE_PARTICLES = new Set([
  "по",
  "из",
  "во",
  "со",
  "ко",
  "кто",
  "что",
  "где",
  "как",
  "какой",
  "чей",
  "то",
  "либо",
  "нибудь",
  "таки",
  "ка",
  "де",
  "с",
]);

export function fPageNumbers(text: string): string {
  return text
    .split("\n")
    .map((line) => (PAGE_NUMBER_LINE_REGEX.test(line.trim()) ? "" : line))
    .join("\n");
}

export function fHeadersFooters(text: string): string {
  const lines = text.split("\n");
  const counts = new Map<string, number>();

  const normalized = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.length > 80) return null;
    const key = trimmed.replace(/\d+/g, "#");
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return key;
  });

  return lines
    .filter((_, index) => {
      const key = normalized[index];
      return key === null || (counts.get(key) ?? 0) < 3;
    })
    .join("\n");
}

export function fDehyphenate(text: string): string {
  return text.replace(/([А-Яа-яЁёA-Za-z]+)-\n([а-яёa-z])/g, (_match, left: string, right: string) => {
    if (DEHYPHENATE_PARTICLES.has(left.toLowerCase())) {
      return `${left}-${right}`;
    }
    return `${left}${right}`;
  });
}

export function fHardWraps(text: string, enabled = JOIN_HARD_WRAPS): string {
  if (!enabled) return text;
  return text.replace(/([^.!?:;…\n])\n(?=[а-яёa-z])/g, "$1 ");
}

export function fTocDots(text: string): string {
  return text.replace(/(\S)[ \t]*[.…]{4,}[ \t]*(\d+)\b/g, "$1 $2");
}
