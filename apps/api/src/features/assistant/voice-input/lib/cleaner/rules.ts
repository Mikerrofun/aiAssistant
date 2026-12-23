import {
  dEllipsis,
  dEmptyMarkers,
  dEmptyMarkersReplacement,
  dFalseStartComma,
  dFalseStartCommaReplacement,
  dFalseStartDash,
  dFalseStartDashReplacement,
  dFalseStartFragment,
  dFalseStartFragmentReplacement,
  dGlue,
  dHangingPrepositions,
  dHomoglyphs,
  dPunctSpace,
  dRepeatedPunct,
  dRepeatedWords,
  dRepeatedWordsReplacement,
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
  mInvisibleReplacement,
  mReplacementChar,
  mReplacementCharReplacement,
  mWhitespace,
} from "./mechanical";
import {
  sElongated,
  sFillersAlways,
  sFillersAlwaysReplacement,
  sFillersDelimited,
  sPunctFix,
} from "./speech";

export type CleanupRule = {
  id: string;
  group: "mechanical" | "file" | "defects" | "speech";
  apply: (text: string, cachedMatches?: RegExpExecArray[]) => string;
  cachedReplacement?: (match: RegExpExecArray) => string;
  cachedProtected?: boolean;
};

export const CLEANUP_RULES: CleanupRule[] = [
  { id: "m-eol-bom", group: "mechanical", apply: mEolBom },
  { id: "m-html-tags", group: "mechanical", apply: mHtmlTags },
  {
    id: "m-invisible",
    group: "mechanical",
    apply: mInvisible,
    cachedReplacement: mInvisibleReplacement,
  },
  {
    id: "m-replacement-char",
    group: "mechanical",
    apply: mReplacementChar,
    cachedReplacement: mReplacementCharReplacement,
  },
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
  {
    id: "d-false-start-dash",
    group: "defects",
    apply: dFalseStartDash,
    cachedReplacement: dFalseStartDashReplacement,
    cachedProtected: true,
  },
  {
    id: "d-false-start-comma",
    group: "defects",
    apply: dFalseStartComma,
    cachedReplacement: dFalseStartCommaReplacement,
    cachedProtected: true,
  },
  {
    id: "d-false-start-fragment",
    group: "defects",
    apply: dFalseStartFragment,
    cachedReplacement: dFalseStartFragmentReplacement,
    cachedProtected: true,
  },
  { id: "d-stutter", group: "defects", apply: dStutter },
  {
    id: "d-repeated-words",
    group: "defects",
    apply: dRepeatedWords,
    cachedReplacement: dRepeatedWordsReplacement,
    cachedProtected: true,
  },
  { id: "d-ellipsis", group: "defects", apply: dEllipsis },
  { id: "d-hanging-prepositions", group: "defects", apply: dHangingPrepositions },
  { id: "d-punct-space", group: "defects", apply: dPunctSpace },
  { id: "d-slash-space", group: "defects", apply: dSlashSpace },
  { id: "d-repeated-punct", group: "defects", apply: dRepeatedPunct },
  {
    id: "d-empty-markers",
    group: "defects",
    apply: dEmptyMarkers,
    cachedReplacement: dEmptyMarkersReplacement,
  },

  {
    id: "s-fillers-always",
    group: "speech",
    apply: sFillersAlways,
    cachedReplacement: sFillersAlwaysReplacement,
    cachedProtected: true,
  },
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
