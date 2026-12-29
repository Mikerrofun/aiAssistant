export type ContextStatus = "IN_CONTEXT" | "ARCHIVED";
export type ContextRole = "USER" | "ASSISTANT";

export type AssistantContextEntry = {
  id: string;
  assistantId: string;
  runId: string | null;
  role: ContextRole;
  pendingActionId: string | null;
  metadata: Record<string, unknown> | null;
  text: string;
  status: ContextStatus;
  createdAt: Date;
};
