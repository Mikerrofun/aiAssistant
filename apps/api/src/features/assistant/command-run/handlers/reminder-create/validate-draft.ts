import type {
  PendingActionCandidate,
  ReminderCreatePayload,
} from "@/entities/pending-action/model/types";
import {
  computeRemindAt,
  normalizeReminderDraft,
  zonedDateTimeToUtc,
} from "@/entities/reminder/lib/compute-remind-at";
import { DEFAULT_REMINDER_TIMEZONE } from "@/entities/reminder/model/config";
import type { ReminderDraft, ReminderRecord } from "@/entities/reminder/model/types";
import type { TaskWithProjectRecord } from "@/entities/task/model/types";
import { buildReminderCreateProposal } from "../../lib/build-proposal";
import { formatLocalDateTime } from "../../lib/format-local-time";
import {
  REMINDER_CLARIFICATION_CANDIDATES_MAX,
  REMINDER_DEFAULT_HOURS,
} from "../../model/config";
import type {
  ReminderCandidateTask,
  ReminderCreateLlmOutput,
  ReminderCreateProposal,
} from "../../model/types";

type ResolvedReminderSlot = {
  reminder: ReminderDraft;
  resolvedRemindAt: Date;
  isApproximate: boolean;
  usedDefaultTime: boolean;
};

function computeDefaultReminderForTask(input: {
  dueDate: string | null;
  dueTime: string | null;
  now: Date;
  timezone: string;
}): ResolvedReminderSlot {
  if (input.dueDate && input.dueTime) {
    const dueUtc = zonedDateTimeToUtc(input.dueDate, input.dueTime, input.timezone);
    if (dueUtc) {
      const twoHoursBefore = new Date(dueUtc.getTime() - REMINDER_DEFAULT_HOURS * 3_600_000);
      if (twoHoursBefore.getTime() > input.now.getTime()) {
        return {
          reminder: {
            kind: "CUSTOM",
            remindAt: twoHoursBefore.toISOString(),
            remindTime: formatLocalDateTime(twoHoursBefore, input.timezone).slice(11, 16),
            isApproximate: false,
          },
          resolvedRemindAt: twoHoursBefore,
          isApproximate: false,
          usedDefaultTime: true,
        };
      }
    }
  }

  const fallbackAt = new Date(input.now.getTime() + REMINDER_DEFAULT_HOURS * 3_600_000);
  return {
    reminder: {
      kind: "CUSTOM",
      remindAt: fallbackAt.toISOString(),
      remindTime: formatLocalDateTime(fallbackAt, input.timezone).slice(11, 16),
      isApproximate: true,
    },
    resolvedRemindAt: fallbackAt,
    isApproximate: true,
    usedDefaultTime: true,
  };
}

export function resolveReminderDraftForExistingTask(input: {
  rawReminder: ReminderDraft | null | undefined;
  dueDate: string | null;
  dueTime: string | null;
  now: Date;
  timezone: string;
}): ResolvedReminderSlot {
  const normalized = normalizeReminderDraft(input.rawReminder);
  if (normalized) {
    const computed = computeRemindAt({
      draft: normalized,
      dueDate: input.dueDate,
      dueTime: input.dueTime,
      now: input.now,
      timezone: input.timezone,
    });
    if (computed) {
      return {
        reminder: {
          ...normalized,
          remindAt:
            normalized.kind === "CUSTOM"
              ? computed.remindAt.toISOString()
              : (normalized.remindAt ?? null),
          isApproximate: computed.isApproximate,
        },
        resolvedRemindAt: computed.remindAt,
        isApproximate: computed.isApproximate,
        usedDefaultTime: false,
      };
    }

    // Requested relative rule cannot be computed in the future (e.g. DAY_BEFORE without dueDate
    // or a past slot); fall back to now + 2h so the draft remains confirmable.
    const fallbackAt = new Date(input.now.getTime() + REMINDER_DEFAULT_HOURS * 3_600_000);
    return {
      reminder: {
        kind: "CUSTOM",
        remindAt: fallbackAt.toISOString(),
        remindTime: formatLocalDateTime(fallbackAt, input.timezone).slice(11, 16),
        isApproximate: true,
      },
      resolvedRemindAt: fallbackAt,
      isApproximate: true,
      usedDefaultTime: true,
    };
  }

  return computeDefaultReminderForTask({
    dueDate: input.dueDate,
    dueTime: input.dueTime,
    now: input.now,
    timezone: input.timezone,
  });
}

function toTargetTaskCandidate(task: ReminderCandidateTask): PendingActionCandidate {
  return {
    kind: "target_task",
    taskId: task.id,
    projectId: task.projectId,
    projectName: task.projectName,
    parentProjectName: task.parentProjectName,
    title: task.title,
    dueDate: task.dueDate,
    dueTime: task.dueTime,
    score: Math.round(task.score * 1000) / 1000,
    existingRemindAt: task.existingReminder ? task.existingReminder.remindAt.toISOString() : null,
  };
}

function buildReminderAssistantSummary(input: {
  status: "PENDING" | "NEEDS_CLARIFICATION";
  payload: ReminderCreatePayload;
  clarificationQuestion: string | null;
  timezone: string;
}): string {
  if (input.status === "NEEDS_CLARIFICATION") {
    return (
      input.clarificationQuestion ??
      "Уточните, к какой именно задаче поставить напоминание."
    );
  }

  const title = input.payload.taskTitle ? `«${input.payload.taskTitle}»` : "выбранной задаче";
  const newTime = input.payload.resolvedRemindAt
    ? formatLocalDateTime(new Date(input.payload.resolvedRemindAt), input.timezone)
    : "не задано";
  const approxSuffix = input.payload.isApproximate ? " (~)" : "";

  if (input.payload.operation === "replace" && input.payload.existingRemindAt) {
    const oldTime = formatLocalDateTime(new Date(input.payload.existingRemindAt), input.timezone);
    return `Будет заменено напоминание к задаче ${title}: ${oldTime} → ${newTime}${approxSuffix}.`;
  }

  const defaultNote = input.payload.usedDefaultTime ? " (время по умолчанию)" : "";
  return `Подготовлено напоминание к задаче ${title} на ${newTime}${approxSuffix}${defaultNote}.`;
}

export type ValidateReminderDraftInput = {
  draft: ReminderCreateLlmOutput;
  candidates: readonly ReminderCandidateTask[];
  now: Date;
  timezone?: string;
};

export function validateReminderDraft(
  input: ValidateReminderDraftInput,
): ReminderCreateProposal {
  const timezone = input.timezone ?? DEFAULT_REMINDER_TIMEZONE;
  const byId = new Map(input.candidates.map((task) => [task.id, task]));

  // Only accept taskId that actually came from retrieved active candidates.
  const selectedTask =
    input.draft.taskId && byId.has(input.draft.taskId)
      ? byId.get(input.draft.taskId)!
      : null;

  if (!selectedTask) {
    const chosen: ReminderCandidateTask[] = [];
    const seen = new Set<string>();
    for (const candidateId of input.draft.candidateTaskIds) {
      const task = byId.get(candidateId);
      if (!task || seen.has(task.id)) continue;
      seen.add(task.id);
      chosen.push(task);
      if (chosen.length >= REMINDER_CLARIFICATION_CANDIDATES_MAX) break;
    }
    if (chosen.length === 0) {
      for (const task of input.candidates.slice(0, REMINDER_CLARIFICATION_CANDIDATES_MAX)) {
        chosen.push(task);
      }
    }

    const clarificationQuestion =
      input.draft.clarificationQuestion?.trim() ||
      (chosen.length > 0
        ? "Уточните, к какой именно задаче поставить напоминание?"
        : "Не удалось найти подходящую активную задачу. Укажите задачу вручную.");

    const payload: ReminderCreatePayload = {
      taskId: null,
      taskTitle: null,
      taskDueDate: null,
      taskDueTime: null,
      projectId: null,
      projectName: null,
      parentProjectId: null,
      parentProjectName: null,
      reminder: normalizeReminderDraft(input.draft.reminder),
      resolvedRemindAt: null,
      isApproximate: false,
      operation: "create",
      existingReminderId: null,
      existingRemindAt: null,
      usedDefaultTime: false,
    };

    return buildReminderCreateProposal({
      status: "NEEDS_CLARIFICATION",
      payload,
      candidates: chosen.map(toTargetTaskCandidate),
      clarificationQuestion,
      now: input.now,
      assistantSummary: buildReminderAssistantSummary({
        status: "NEEDS_CLARIFICATION",
        payload,
        clarificationQuestion,
        timezone,
      }),
    });
  }

  const slot = resolveReminderDraftForExistingTask({
    rawReminder: input.draft.reminder,
    dueDate: selectedTask.dueDate,
    dueTime: selectedTask.dueTime,
    now: input.now,
    timezone,
  });

  const existing = selectedTask.existingReminder;
  const payload: ReminderCreatePayload = {
    taskId: selectedTask.id,
    taskTitle: selectedTask.title,
    taskDueDate: selectedTask.dueDate,
    taskDueTime: selectedTask.dueTime,
    projectId: selectedTask.projectId,
    projectName: selectedTask.projectName,
    parentProjectId: selectedTask.parentProjectId,
    parentProjectName: selectedTask.parentProjectName,
    reminder: slot.reminder,
    resolvedRemindAt: slot.resolvedRemindAt.toISOString(),
    isApproximate: slot.isApproximate,
    operation: existing ? "replace" : "create",
    existingReminderId: existing ? existing.id : null,
    existingRemindAt: existing ? existing.remindAt.toISOString() : null,
    usedDefaultTime: slot.usedDefaultTime,
  };

  return buildReminderCreateProposal({
    status: "PENDING",
    payload,
    candidates: [],
    clarificationQuestion: null,
    now: input.now,
    assistantSummary: buildReminderAssistantSummary({
      status: "PENDING",
      payload,
      clarificationQuestion: null,
      timezone,
    }),
  });
}

export type RevalidateManualReminderDraftInput = {
  currentPayload: ReminderCreatePayload;
  patch: Partial<{
    taskId: string | null;
    reminder: ReminderDraft | null;
  }>;
  resolvedTask: TaskWithProjectRecord | null;
  existingReminder: ReminderRecord | null;
  currentCandidates: readonly PendingActionCandidate[];
  now?: Date;
  timezone?: string;
};

export function revalidateManualReminderDraft(input: RevalidateManualReminderDraftInput): {
  payload: ReminderCreatePayload;
  status: "PENDING" | "NEEDS_CLARIFICATION";
  clarificationQuestion: string | null;
  candidates: PendingActionCandidate[];
} {
  const now = input.now ?? new Date();
  const timezone = input.timezone ?? DEFAULT_REMINDER_TIMEZONE;
  const rawReminder =
    input.patch.reminder !== undefined
      ? normalizeReminderDraft(input.patch.reminder)
      : normalizeReminderDraft(input.currentPayload.reminder);

  if (!input.resolvedTask) {
    return {
      payload: {
        ...input.currentPayload,
        taskId: null,
        taskTitle: null,
        taskDueDate: null,
        taskDueTime: null,
        projectId: null,
        projectName: null,
        parentProjectId: null,
        parentProjectName: null,
        reminder: rawReminder,
        resolvedRemindAt: null,
        isApproximate: false,
        operation: "create",
        existingReminderId: null,
        existingRemindAt: null,
        usedDefaultTime: false,
      },
      status: "NEEDS_CLARIFICATION",
      clarificationQuestion: "Выберите активную задачу для установки напоминания.",
      candidates: [...input.currentCandidates],
    };
  }

  const slot = resolveReminderDraftForExistingTask({
    rawReminder,
    dueDate: input.resolvedTask.dueDate,
    dueTime: input.resolvedTask.dueTime,
    now,
    timezone,
  });

  const existing =
    input.existingReminder && input.existingReminder.kind !== "OVERDUE_3_DAYS"
      ? input.existingReminder
      : null;

  return {
    payload: {
      taskId: input.resolvedTask.id,
      taskTitle: input.resolvedTask.title,
      taskDueDate: input.resolvedTask.dueDate,
      taskDueTime: input.resolvedTask.dueTime,
      projectId: input.resolvedTask.projectId,
      projectName: input.resolvedTask.projectName,
      parentProjectId: input.resolvedTask.parentProjectId,
      parentProjectName: input.resolvedTask.parentProjectName,
      reminder: slot.reminder,
      resolvedRemindAt: slot.resolvedRemindAt.toISOString(),
      isApproximate: slot.isApproximate,
      operation: existing ? "replace" : "create",
      existingReminderId: existing ? existing.id : null,
      existingRemindAt: existing ? existing.remindAt.toISOString() : null,
      usedDefaultTime: slot.usedDefaultTime,
    },
    status: "PENDING",
    clarificationQuestion: null,
    candidates: [],
  };
}
