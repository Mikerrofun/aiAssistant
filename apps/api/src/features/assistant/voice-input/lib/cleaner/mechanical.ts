export function mEolBom(text: string): string {
  return text.replace(/\uFEFF/g, "").replace(/\r\n?/g, "\n");
}

const HTML_BLOCK_TAG = /<\s*\/?\s*(?:p|div|li|h[1-6])\b[^>]*>/gi;
const HTML_BR_TAG = /<\s*br\s*\/?\s*>/gi;
const HTML_ANY_TAG = /<\/?[a-zA-Z][^>]*>/g;

const HTML_ENTITIES: [RegExp, string][] = [
  [/&nbsp;/gi, " "],
  [/&amp;/gi, "&"],
  [/&lt;/gi, "<"],
  [/&gt;/gi, ">"],
  [/&quot;/gi, '"'],
  [/&#39;/gi, "'"],
  [/&laquo;/gi, "«"],
  [/&raquo;/gi, "»"],
  [/&mdash;/gi, "—"],
  [/&ndash;/gi, "–"],
  [/&hellip;/gi, "…"],
];

export function mHtmlTags(text: string): string {
  let result = text.replace(HTML_BR_TAG, "\n").replace(HTML_BLOCK_TAG, "\n").replace(HTML_ANY_TAG, "");
  for (const [pattern, replacement] of HTML_ENTITIES) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

export function mInvisible(text: string): string {
  return text
    .replace(/[\u200B-\u200D\u2060\uFEFF\u180E\u00AD]/g, "")
    .replace(/[\u00A0\u202F\u2007]/g, " ");
}

export function mReplacementChar(text: string): string {
  return text.replace(/\uFFFD/g, "");
}

export function mWhitespace(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n");
}

export function mBlankLines(text: string): string {
  return text
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+/, "")
    .replace(/\n+$/, "");
}
