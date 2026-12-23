export type RunStatus = "PROCESSING" | "DONE" | "FAILED";

export type AssistantRun = {
  id: string;
  assistantId: string;
  promptVersion: string | null;
  status: RunStatus;
  textBefore: string | null;
  textAfter: string | null;
  llmDiff: { input: string; replace: string }[] | null;
  contentHash: string | null;
  error: string | null;
  pipelineStats: Record<string, unknown> | null;
  createdAt: Date;
  source: "voice" | "text";
  stage: "created" | "stt" | "validation" | "done" | "failed";
  costs: Record<string, unknown> | null;
};

export type DoneRunSummary = {
  id: string;
  text: string;
  createdAt: Date;
};
