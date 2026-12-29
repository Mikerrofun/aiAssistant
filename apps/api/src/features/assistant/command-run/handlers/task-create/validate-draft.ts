import type {
  PendingActionCandidate,
  TaskCreatePayload,
  TaskDuplicateWarning,
  TaskMissingField,
} from "@/entities/pending-action/model/types";
import type { ActiveProjectForRouting } from "@/entities/project/model/types";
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

function daysBetweenIsoDates(left: string, right: string): number | null {
  const validLeft = parseValidIsoDate(left);
  const validRight = parseValidIsoDate(right);
  if (!validLeft || !validRight) return null;

  const leftMs = Date.parse(`${validLeft}T00:00:00Z`);
  const rightMs = Date.parse(`${validRight}T00:00:00Z`);
  return Math.round(Math.abs(leftMs - rightMs) / (24 * 60 * 60 * 1000));
}

function buildFallbackClarificationQuestion(missingFields: readonly TaskMissingField[]): string {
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

function buildAssistantSummary(input: {
  status: "PENDING" | "NEEDS_CLARIFICATION";
  payload: TaskCreatePayload;
  clarificationQuestion: string | null;
}): string {
  const titlePart = input.payload.title ? `«${input.payload.title}»` : "без названия";
  const details: string[] = [];
  if (input.payload.projectName) details.push(`проект: ${input.payload.projectName}`);
  if (input.payload.dueDate) {
    const timeSuffix = input.payload.dueTime ? ` в ${input.payload.dueTime}` : "";
    details.push(`срок: ${input.payload.dueDate}${timeSuffix}`);
  }
  const meta = details.length > 0 ? ` (${details.join(", ")})` : "";

  if (input.status === "NEEDS_CLARIFICATION" && input.clarificationQuestion) {
    return `Черновик задачи ${titlePart}${meta}. ${input.clarificationQuestion}`;
  }
  return `Подготовлена задача ${titlePart}${meta}.`;
}

export type ValidateTaskDraftInput = {
  draft: TaskCreateLlmOutput;
  router: RouterOutput;
  projects: readonly ActiveProjectForRouting[];
  similarTasks: readonly SimilarActiveTask[];
  now: Date;
};

export function validateTaskDraft(input: ValidateTaskDraftInput): CommandProposal {
  const projectsById = new Map(input.projects.map((project) => [project.id, project]));

  const title = input.draft.title?.trim() || null;
  const rawDescription = input.draft.description?.trim() || null;
  const description = rawDescription && rawDescription !== title ? rawDescription : null;

  const matchedProject = input.router.projectId
    ? (projectsById.get(input.router.projectId) ?? null)
    : null;
  const projectId = matchedProject?.id ?? null;
  const projectName = matchedProject?.name ?? null;

  const dueDate = parseValidIsoDate(input.draft.dueDate);
  // Time is never synthesized by default, and a standalone time without a valid
  // date is dropped so the card stays consistent.
  const dueTime = dueDate ? parseValidTime(input.draft.dueTime) : null;
  const dateApproximate = dueDate ? input.draft.dateApproximate === true : false;
  const priority = input.draft.priority === "URGENT" ? "URGENT" : "NORMAL";

  const missingFields: TaskMissingField[] = [];
  if (!title) missingFields.push("title");
  if (!projectId) missingFields.push("projectId");
  if (!dueDate) missingFields.push("dueDate");

  // Missing title, project, or date puts the draft into NEEDS_CLARIFICATION so
  // the user sees what needs to be filled before confirming.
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

  const warnings: TaskDuplicateWarning[] = scoredSimilar.map(({ task, taskDueDate, sameOrNearDate }) => {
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
  });

  const candidates: PendingActionCandidate[] = [];
  const shouldExposeProjectCandidates = !projectId || input.router.projectCandidates.length > 1;
  if (shouldExposeProjectCandidates) {
    for (const candidate of input.router.projectCandidates) {
      const project = projectsById.get(candidate.projectId);
      if (!project) continue;
      candidates.push({
        kind: "project",
        projectId: project.id,
        name: project.name,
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
    dueDate,
    dueTime,
    dateApproximate,
    priority,
    missingFields,
    warnings,
  };

  const clarificationQuestion =
    status === "NEEDS_CLARIFICATION"
      ? (input.draft.clarificationQuestion?.trim() || buildFallbackClarificationQuestion(missingFields))
      : null;

  return {
    actionType: "task.create",
    status,
    payload,
    candidates,
    clarificationQuestion,
    expiresAt: new Date(input.now.getTime() + PENDING_ACTION_TTL_MS),
    assistantSummary: buildAssistantSummary({ status, payload, clarificationQuestion }),
  };
}
