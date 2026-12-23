import type { LlmUsage, LlmUsageTotals } from "@/features/assistant/models/types";

export type LlmEdit = { input: string; replace: string };

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type LlmModelResponse = {
  rawContent: string;
  model?: string | null;
  reasoning?: string | null;
  usage?: LlmUsage;
  attemptedModels?: string[];
  fallbackUsed?: boolean;
};

export type LlmCallModel = (input: { messages: ChatMessage[] }) => Promise<LlmModelResponse>;

export type LlmRunConfig = {
  maxRepairAttempts: number;
  maxEdits: number;
  maxEditLength: number;
};

export type TranscriptGuardResult = {
  ok: boolean;
  errors: string[];
  lengthDropRatio: number;
  missingNumbers: string[];
};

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

export type LlmEditSchemaLimits = {
  maxEdits: number;
  maxEditLength: number;
};

export type LlmEditsResponse = { edits: LlmEdit[] };

export type CheckResponseResult =
  | { ok: true; edits: LlmEdit[] }
  | { ok: false; errors: string[] };

export type BuildRepairMessageInput = {
  errors: string[];
  currentText: string;
  rejectedEdits?: LlmEdit[];
};

export type RunLlmRunInput = {
  text: string;
  promptText: string;
  callModel: LlmCallModel;
  config?: Partial<LlmRunConfig>;
};

export type LlmRunResult = {
  status: "ok" | "partial" | "reverted";
  edits: LlmEdit[] | null;
  attempts: number;
  repairUsed: boolean;
  errorCode: string | null;
  errors: string[];
  model: string | null;
  usage: LlmUsageTotals;
  reasoningChars: number;
  attemptedModels: string[];
  fallbackUsed: boolean;
  usageByModel: Record<string, LlmUsageTotals>;
};
