import type {
  PendingActionCandidate,
  TaskCreatePayload,
  TaskDuplicateWarning,
  TaskMissingField,
} from "@/entities/pending-action/model/types";
import type { ActiveProjectForRouting } from "@/entities/project/model/types";
import {
  computeRemindAt,
  getLocalDateKey,
  normalizeReminderDraft,
  parseRemindAtIso,
} from "@/entities/reminder/lib/compute-remind-at";
import { DEFAULT_REMINDER_TIMEZONE } from "@/entities/reminder/model/config";
import type { ReminderDraft } from "@/entities/reminder/model/types";
import type { SimilarActiveTask } from "@/entities/task/model/types";
import {
  DUPLICATE_WARNING_MAX,
  NEAR_DATE_WINDOW_DAYS,
  PENDING_ACTION_TTL_MS,
  SIMILAR_TASK_MIN_SCORE,
} from "../../model/config";
import type { CommandProposal, RouterOutput, TaskCreateLlmOutput } from "../../model/types";

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_HM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function parseValidIsoDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  const match = ISO_DATE_RE.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return trimmed;
}

export function parseValidTime(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return TIME_HM_RE.test(trimmed) ? trimmed : null;
}

function normalizeOptionalString(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function daysBetweenIsoDates(left: string, right: string): number | null {
  const validLeft = parseValidIsoDate(left);
  const validRight = parseValidIsoDate(right);
  if (!validLeft || !validRight) return null;

  const leftMs = Date.parse(`${validLeft}T00:00:00Z`);
  const rightMs = Date.parse(`${validRight}T00:00:00Z`);
  return Math.round(Math.abs(leftMs - rightMs) / (24 * 60 * 60 * 1000));
}

export function buildFallbackClarificationQuestion(
  missingFields: readonly TaskMissingField[],
): string {
  const labels: Record<TaskMissingField, string> = {
    title: "название задачи",
    projectId: "проект",
    dueDate: "срок выполнения",
  };
  const missingLabels = missingFields.map((field) => labels[field]);
  if (missingLabels.length === 1) {
    return `Уточните, пожалуйста, ${missingLabels[0]} для задачи.`;
  }
  const last = missingLabels.pop();
  return `Уточните, пожалуйста, ${missingLabels.join(", ")} и ${last} для задачи.`;
}

function formatSummaryDateTime(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")} ${pick("hour")}:${pick("minute")}`;
}

function buildAssistantSummary(input: {
  status: "PENDING" | "NEEDS_CLARIFICATION";
  payload: TaskCreatePayload;
  clarificationQuestion: string | null;
  now: Date;
  timezone: string;
}): string {
  const titlePart = input.payload.title ? `«${input.payload.title}»` : "без названия";
  const details: string[] = [];
  if (input.payload.projectName) {
    const projectLabel = input.payload.parentProjectName
      ? `${input.payload.parentProjectName} / ${input.payload.projectName}`
      : input.payload.projectName;
    details.push(`проект: ${projectLabel}`);
  }
  if (input.payload.dueDate) {
    const timeSuffix = input.payload.dueTime ? ` в ${input.payload.dueTime}` : "";
    details.push(`срок: ${input.payload.dueDate}${timeSuffix}`);
  }
  if (input.payload.assignee) {
    details.push(`исполнитель: ${input.payload.assignee}`);
  }
  const computedReminder = computeRemindAt({
    draft: input.payload.reminder,
    dueDate: input.payload.dueDate,
    dueTime: input.payload.dueTime,
    now: input.now,
    timezone: input.timezone,
  });
  if (computedReminder) {
    const approxSuffix = computedReminder.isApproximate ? " (~)" : "";
    details.push(
      `напоминание: ${formatSummaryDateTime(computedReminder.remindAt, input.timezone)}${approxSuffix}`,
    );
  } else {
    details.push("без напоминания");
  }
  const meta = details.length > 0 ? ` (${details.join(", ")})` : "";

  if (input.status === "NEEDS_CLARIFICATION" && input.clarificationQuestion) {
    return `Черновик задачи ${titlePart}${meta}. ${input.clarificationQuestion}`;
  }
  return `Подготовлена задача ${titlePart}${meta}.`;
}

function formatLocalTimeHm(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const hour = parts.find((part) => part.type === "hour")?.value ?? "00";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
  return `${hour}:${minute}`;
}

function hydrateReminderAndDueDate(input: {
  dueDate: string | null;
  reminder: ReminderDraft | null;
  timezone: string;
}): { dueDate: string | null; reminder: ReminderDraft | null } {
  let dueDate = input.dueDate;
  let reminder = input.reminder;

  if (reminder?.kind === "CUSTOM" && reminder.remindAt) {
    const parsedRemindAt = parseRemindAtIso(reminder.remindAt, input.timezone);
    if (parsedRemindAt) {
      // Relative phrases like "напомни через 2 часа..." carry a concrete moment even when no
      // separate deadline was stated; derive dueDate so the draft is immediately confirmable.
      if (!dueDate) {
        dueDate = getLocalDateKey(parsedRemindAt, input.timezone);
      }
      if (!reminder.remindTime) {
        reminder = {
          ...reminder,
          remindTime: formatLocalTimeHm(parsedRemindAt, input.timezone),
        };
      }
    }
  }

  return { dueDate, reminder };
}

export type ValidateTaskDraftInput = {
  draft: TaskCreateLlmOutput;
  router: RouterOutput;
  projects: readonly ActiveProjectForRouting[];
  similarTasks: readonly SimilarActiveTask[];
  now: Date;
  timezone?: string;
};

export function validateTaskDraft(input: ValidateTaskDraftInput): CommandProposal {
  const projectsById = new Map(input.projects.map((project) => [project.id, project]));

  const title = normalizeOptionalString(input.draft.title);
  const rawDescription = normalizeOptionalString(input.draft.description);
  const description = rawDescription && rawDescription !== title ? rawDescription : null;

  const owner = normalizeOptionalString(input.draft.owner);
  const assignee = normalizeOptionalString(input.draft.assignee);
  const rawNextStep = normalizeOptionalString(input.draft.nextStep);
  const nextStep = rawNextStep && rawNextStep !== title ? rawNextStep : null;

  const matchedProject = input.router.projectId
    ? (projectsById.get(input.router.projectId) ?? null)
    : null;
  const projectId = matchedProject?.id ?? null;
  const projectName = matchedProject?.name ?? null;
  const parentProject = matchedProject?.parentId
    ? (projectsById.get(matchedProject.parentId) ?? null)
    : null;
  const parentProjectId = parentProject?.id ?? null;
  const parentProjectName = parentProject?.name ?? null;

  const timezone = input.timezone ?? DEFAULT_REMINDER_TIMEZONE;
  const rawDueDate = parseValidIsoDate(input.draft.dueDate);
  // Time is never synthesized by default, and a standalone time without a valid
  // date is dropped so the card stays consistent.
  const dueTime = rawDueDate ? parseValidTime(input.draft.dueTime) : null;
  const dateApproximate = rawDueDate ? input.draft.dateApproximate === true : false;
  const priority = input.draft.priority === "URGENT" ? "URGENT" : "NORMAL";
  const { dueDate, reminder } = hydrateReminderAndDueDate({
    dueDate: rawDueDate,
    reminder: normalizeReminderDraft(input.draft.reminder),
    timezone,
  });

  const missingFields: TaskMissingField[] = [];
  if (!title) missingFields.push("title");
  if (!projectId) missingFields.push("projectId");
  if (!dueDate) missingFields.push("dueDate");

  // Missing title, project, or date puts the draft into NEEDS_CLARIFICATION so
  // the user sees what needs to be filled before confirming.
  // Optional fields (owner, assignee, nextStep) never block confirmation.
  const status: "PENDING" | "NEEDS_CLARIFICATION" =
    missingFields.length > 0 ? "NEEDS_CLARIFICATION" : "PENDING";

  const scoredSimilar = input.similarTasks
    .filter((task) => task.score >= SIMILAR_TASK_MIN_SCORE)
    .map((task) => {
      const taskDueDate = parseValidIsoDate(task.dueDate);
      const diffDays = dueDate && taskDueDate ? daysBetweenIsoDates(dueDate, taskDueDate) : null;
      const sameOrNearDate = diffDays !== null && diffDays <= NEAR_DATE_WINDOW_DAYS;
      return {
        task,
        taskDueDate,
        sameOrNearDate,
      };
    })
    .sort((left, right) => {
      if (left.sameOrNearDate !== right.sameOrNearDate) {
        return left.sameOrNearDate ? -1 : 1;
      }
      return right.task.score - left.task.score;
    })
    .slice(0, DUPLICATE_WARNING_MAX);

  const warnings: TaskDuplicateWarning[] = scoredSimilar.map(
    ({ task, taskDueDate, sameOrNearDate }) => {
      const dateNote = taskDueDate ? ` (срок ${taskDueDate})` : "";
      return {
        code: "similar_task_found",
        message: sameOrNearDate
          ? `Похожая активная задача на близкую дату: «${task.title}»${dateNote}`
          : `Найдена похожая активная задача: «${task.title}»${dateNote}`,
        taskId: task.id,
        taskTitle: task.title,
        taskDueDate,
        sameOrNearDate,
      };
    },
  );

  const candidates: PendingActionCandidate[] = [];
  const shouldExposeProjectCandidates = !projectId || input.router.projectCandidates.length > 1;
  if (shouldExposeProjectCandidates) {
    for (const candidate of input.router.projectCandidates) {
      const project = projectsById.get(candidate.projectId);
      if (!project) continue;
      const candidateParent = project.parentId ? (projectsById.get(project.parentId) ?? null) : null;
      candidates.push({
        kind: "project",
        projectId: project.id,
        name: candidateParent ? `${candidateParent.name} / ${project.name}` : project.name,
        confidence: candidate.confidence,
        reason: candidate.reason,
      });
    }
  }

  for (const { task, taskDueDate, sameOrNearDate } of scoredSimilar) {
    candidates.push({
      kind: "similar_task",
      taskId: task.id,
      projectId: task.projectId,
      title: task.title,
      dueDate: taskDueDate,
      score: Math.round(task.score * 1000) / 1000,
      sameOrNearDate,
    });
  }

  const payload: TaskCreatePayload = {
    title,
    description,
    projectId,
    projectName,
    parentProjectId,
    parentProjectName,
    owner,
    assignee,
    nextStep,
    dueDate,
    dueTime,
    dateApproximate,
    priority,
    reminder,
    missingFields,
    warnings,
  };

  const clarificationQuestion =
    status === "NEEDS_CLARIFICATION"
      ? (input.draft.clarificationQuestion?.trim() ||
          buildFallbackClarificationQuestion(missingFields))
      : null;

  return {
    actionType: "task.create",
    status,
    payload,
    candidates,
    clarificationQuestion,
    expiresAt: new Date(input.now.getTime() + PENDING_ACTION_TTL_MS),
    assistantSummary: buildAssistantSummary({
      status,
      payload,
      clarificationQuestion,
      now: input.now,
      timezone,
    }),
  };
}

export type RevalidateManualTaskDraftInput = {
  currentPayload: TaskCreatePayload;
  patch: Partial<{
    title: string | null;
    description: string | null;
    projectId: string | null;
    owner: string | null;
    assignee: string | null;
    nextStep: string | null;
    dueDate: string | null;
    dueTime: string | null;
    dateApproximate: boolean;
    priority: "NORMAL" | "URGENT";
    reminder: ReminderDraft | null;
  }>;
  projects: readonly ActiveProjectForRouting[];
  currentCandidates: readonly PendingActionCandidate[];
  timezone?: string;
};

export function revalidateManualTaskDraft(input: RevalidateManualTaskDraftInput): {
  payload: TaskCreatePayload;
  status: "PENDING" | "NEEDS_CLARIFICATION";
  clarificationQuestion: string | null;
  candidates: PendingActionCandidate[];
} {
  const projectsById = new Map(input.projects.map((project) => [project.id, project]));

  const title =
    input.patch.title !== undefined
      ? normalizeOptionalString(input.patch.title)
      : normalizeOptionalString(input.currentPayload.title);

  const rawDescription =
    input.patch.description !== undefined
      ? normalizeOptionalString(input.patch.description)
      : normalizeOptionalString(input.currentPayload.description);
  const description = rawDescription && rawDescription !== title ? rawDescription : null;

  const owner =
    input.patch.owner !== undefined
      ? normalizeOptionalString(input.patch.owner)
      : normalizeOptionalString(input.currentPayload.owner);

  const assignee =
    input.patch.assignee !== undefined
      ? normalizeOptionalString(input.patch.assignee)
      : normalizeOptionalString(input.currentPayload.assignee);

  const rawNextStep =
    input.patch.nextStep !== undefined
      ? normalizeOptionalString(input.patch.nextStep)
      : normalizeOptionalString(input.currentPayload.nextStep);
  const nextStep = rawNextStep && rawNextStep !== title ? rawNextStep : null;

  const requestedProjectId =
    input.patch.projectId !== undefined ? input.patch.projectId : input.currentPayload.projectId;
  const matchedProject = requestedProjectId ? (projectsById.get(requestedProjectId) ?? null) : null;
  const projectId = matchedProject?.id ?? null;
  const projectName = matchedProject?.name ?? null;
  const parentProject = matchedProject?.parentId
    ? (projectsById.get(matchedProject.parentId) ?? null)
    : null;
  const parentProjectId = parentProject?.id ?? null;
  const parentProjectName = parentProject?.name ?? null;

  const timezone = input.timezone ?? DEFAULT_REMINDER_TIMEZONE;
  const rawDueDate =
    input.patch.dueDate !== undefined ? input.patch.dueDate : input.currentPayload.dueDate;
  const parsedDueDate = parseValidIsoDate(rawDueDate);

  const rawDueTime =
    input.patch.dueTime !== undefined ? input.patch.dueTime : input.currentPayload.dueTime;
  const dueTime = parsedDueDate ? parseValidTime(rawDueTime) : null;

  const rawDateApprox =
    input.patch.dateApproximate !== undefined
      ? input.patch.dateApproximate
      : input.currentPayload.dateApproximate;
  const dateApproximate = parsedDueDate ? rawDateApprox === true : false;

  const priority =
    (input.patch.priority ?? input.currentPayload.priority) === "URGENT" ? "URGENT" : "NORMAL";

  const rawReminder =
    input.patch.reminder !== undefined
      ? normalizeReminderDraft(input.patch.reminder)
      : normalizeReminderDraft(input.currentPayload.reminder);

  const { dueDate, reminder } = hydrateReminderAndDueDate({
    dueDate: parsedDueDate,
    reminder: rawReminder,
    timezone,
  });

  const missingFields: TaskMissingField[] = [];
  if (!title) missingFields.push("title");
  if (!projectId) missingFields.push("projectId");
  if (!dueDate) missingFields.push("dueDate");

  const status: "PENDING" | "NEEDS_CLARIFICATION" =
    missingFields.length > 0 ? "NEEDS_CLARIFICATION" : "PENDING";

  const clarificationQuestion =
    status === "NEEDS_CLARIFICATION" ? buildFallbackClarificationQuestion(missingFields) : null;

  const candidates = projectId
    ? input.currentCandidates.filter((candidate) => candidate.kind !== "project")
    : [...input.currentCandidates];

  const payload: TaskCreatePayload = {
    title,
    description,
    projectId,
    projectName,
    parentProjectId,
    parentProjectName,
    owner,
    assignee,
    nextStep,
    dueDate,
    dueTime,
    dateApproximate,
    priority,
    reminder,
    missingFields,
    warnings: input.currentPayload.warnings ?? [],
  };

  return {
    payload,
    status,
    clarificationQuestion,
    candidates,
  };
}
