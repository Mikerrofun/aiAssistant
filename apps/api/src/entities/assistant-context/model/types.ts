export type ContextStatus = "IN_CONTEXT" | "ARCHIVED";

export type AssistantContextEntry = {
  id: string;
  assistantId: string;
  runId: string | null;
  text: string;
  status: ContextStatus;
  createdAt: Date;
};
