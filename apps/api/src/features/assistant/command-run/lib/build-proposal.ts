import { PENDING_ACTION_TTL_MS } from "../model/config";
import type {
  CommandProposal,
  ReminderCreateProposal,
  TaskCreateProposal,
} from "../model/types";
import type {
  PendingActionCandidate,
  ReminderCreatePayload,
  TaskCreatePayload,
} from "@/entities/pending-action/model/types";

export function buildTaskCreateProposal(input: {
  status: "PENDING" | "NEEDS_CLARIFICATION";
  payload: TaskCreatePayload;
  candidates: PendingActionCandidate[];
  clarificationQuestion: string | null;
  now: Date;
  assistantSummary: string;
  ttlMs?: number;
}): TaskCreateProposal {
  return {
    actionType: "task.create",
    status: input.status,
    payload: input.payload,
    candidates: input.candidates,
    clarificationQuestion: input.clarificationQuestion,
    expiresAt: new Date(input.now.getTime() + (input.ttlMs ?? PENDING_ACTION_TTL_MS)),
    assistantSummary: input.assistantSummary,
  };
}

export function buildReminderCreateProposal(input: {
  status: "PENDING" | "NEEDS_CLARIFICATION";
  payload: ReminderCreatePayload;
  candidates: PendingActionCandidate[];
  clarificationQuestion: string | null;
  now: Date;
  assistantSummary: string;
  ttlMs?: number;
}): ReminderCreateProposal {
  return {
    actionType: "reminder.create",
    status: input.status,
    payload: input.payload,
    candidates: input.candidates,
    clarificationQuestion: input.clarificationQuestion,
    expiresAt: new Date(input.now.getTime() + (input.ttlMs ?? PENDING_ACTION_TTL_MS)),
    assistantSummary: input.assistantSummary,
  };
}

export function buildCommandProposal(
  input:
    | ({ actionType: "task.create" } & Omit<Parameters<typeof buildTaskCreateProposal>[0], never>)
    | ({ actionType: "reminder.create" } & Omit<
        Parameters<typeof buildReminderCreateProposal>[0],
        never
      >),
): CommandProposal {
  if (input.actionType === "task.create") {
    return buildTaskCreateProposal(input);
  }
  return buildReminderCreateProposal(input);
}
