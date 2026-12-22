import {
  dEllipsis,
  dEmptyMarkers,
  dFalseStartComma,
  dFalseStartDash,
  dFalseStartFragment,
  dGlue,
  dHangingPrepositions,
  dHomoglyphs,
  dPunctSpace,
  dRepeatedPunct,
  dRepeatedWords,
  dSlashSpace,
  dStutter,
  dTruncated,
} from "./defects";
import { fDehyphenate, fHardWraps, fHeadersFooters, fPageNumbers, fTocDots } from "./file-artifacts";
import {
  mBlankLines,
  mEolBom,
  mHtmlTags,
  mInvisible,
  mReplacementChar,
  mWhitespace,
} from "./mechanical";
import { sElongated, sFillersAlways, sFillersDelimited, sPunctFix } from "./speech";

export type CleanupRule = {
  id: string;
  group: "mechanical" | "file" | "defects" | "speech";
  apply: (text: string) => string;
};

export const CLEANUP_RULES: CleanupRule[] = [
  { id: "m-eol-bom", group: "mechanical", apply: mEolBom },
  { id: "m-html-tags", group: "mechanical", apply: mHtmlTags },
  { id: "m-invisible", group: "mechanical", apply: mInvisible },
  { id: "m-replacement-char", group: "mechanical", apply: mReplacementChar },
  { id: "m-whitespace", group: "mechanical", apply: mWhitespace },
  { id: "m-blank-lines", group: "mechanical", apply: mBlankLines },

  { id: "f-page-numbers", group: "file", apply: fPageNumbers },
  { id: "f-headers-footers", group: "file", apply: fHeadersFooters },
  { id: "f-dehyphenate", group: "file", apply: fDehyphenate },
  { id: "f-hard-wraps", group: "file", apply: (text) => fHardWraps(text) },
  { id: "f-toc-dots", group: "file", apply: fTocDots },

  { id: "d-homoglyphs", group: "defects", apply: dHomoglyphs },
  { id: "d-glue", group: "defects", apply: dGlue },
  { id: "d-truncated", group: "defects", apply: dTruncated },
  { id: "d-false-start-dash", group: "defects", apply: dFalseStartDash },
  { id: "d-false-start-comma", group: "defects", apply: dFalseStartComma },
  { id: "d-false-start-fragment", group: "defects", apply: dFalseStartFragment },
  { id: "d-stutter", group: "defects", apply: dStutter },
  { id: "d-repeated-words", group: "defects", apply: dRepeatedWords },
  { id: "d-ellipsis", group: "defects", apply: dEllipsis },
  { id: "d-hanging-prepositions", group: "defects", apply: dHangingPrepositions },
  { id: "d-punct-space", group: "defects", apply: dPunctSpace },
  { id: "d-slash-space", group: "defects", apply: dSlashSpace },
  { id: "d-repeated-punct", group: "defects", apply: dRepeatedPunct },
  { id: "d-empty-markers", group: "defects", apply: dEmptyMarkers },

  { id: "s-fillers-always", group: "speech", apply: sFillersAlways },
  { id: "s-fillers-delimited", group: "speech", apply: sFillersDelimited },
  { id: "s-elongated", group: "speech", apply: sElongated },
  { id: "s-punct-fix", group: "speech", apply: sPunctFix },

  { id: "m-whitespace", group: "mechanical", apply: mWhitespace },
  { id: "m-blank-lines", group: "mechanical", apply: mBlankLines },
];

export const CLEANUP_RULES_BY_ID = new Map<string, CleanupRule>();
for (const rule of CLEANUP_RULES) {
  if (!CLEANUP_RULES_BY_ID.has(rule.id)) {
    CLEANUP_RULES_BY_ID.set(rule.id, rule);
  }
}
