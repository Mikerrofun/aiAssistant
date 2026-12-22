import type { LlmEdit } from "../../model/types";

export type SkippedEditReason = "not_found" | "ambiguous" | "invalid";

export type SkippedEdit = {
  index: number;
  inputPreview: string;
  reason: SkippedEditReason;
};

export type ApplyEditsResult = {
  text: string;
  applied: number;
  appliedEdits: LlmEdit[];
  skipped: SkippedEdit[];
};

function previewInput(input: string): string {
  return input.length > 80 ? `${input.slice(0, 79)}…` : input;
}

export function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let index = 0;
  while ((index = haystack.indexOf(needle, index)) !== -1) {
    count++;
    index += needle.length;
  }
  return count;
}

export function applyReplaceEdits(text: string, edits: LlmEdit[]): ApplyEditsResult {
  let current = text;
  let applied = 0;
  const appliedEdits: LlmEdit[] = [];
  const skipped: SkippedEdit[] = [];

  edits.forEach((edit, index) => {
    const preview = previewInput(edit.input);
    if (!edit.input || edit.input === edit.replace) {
      skipped.push({ index, inputPreview: preview, reason: "invalid" });
      return;
    }

    const occurrences = countOccurrences(current, edit.input);
    if (occurrences === 0) {
      skipped.push({ index, inputPreview: preview, reason: "not_found" });
      return;
    }
    if (occurrences > 1) {
      skipped.push({ index, inputPreview: preview, reason: "ambiguous" });
      return;
    }

    const position = current.indexOf(edit.input);
    current = current.slice(0, position) + edit.replace + current.slice(position + edit.input.length);
    applied++;
    appliedEdits.push(edit);
  });

  return { text: current, applied, appliedEdits, skipped };
}
