import { remindersRepository } from "@/entities/reminder/api/reminders.repository";
import { searchActiveTasks } from "@/entities/task/api/task-search.service";
import type { ChatMessage } from "@/features/assistant/voice-input/validation-run/llm-run/types";
import { extractErrorMeta, recordError } from "@/shared/lib/error-logger";
import { CommandPipelineError } from "@/shared/lib/errors";
import { buildCalendar, formatCalendarForPrompt } from "../../lib/calendar";
import { formatRecentContextForPrompt } from "../../lib/format-context";
import { formatLocalDateTime } from "../../lib/format-local-time";
import { callStructuredLlm } from "../../lib/structured-llm";
import { COMMAND_PROMPT_NAMES, REMINDER_CANDIDATES_LIMIT } from "../../model/config";
import { reminderCreateLlmOutputSchema } from "../../model/schemas";
import type {
  ActionHandler,
  ActionHandlerContext,
  ReminderCandidateTask,
  ReminderCreateLlmOutput,
} from "../../model/types";
import { validateReminderDraft } from "./validate-draft";

function formatCandidatesForPrompt(
  candidates: readonly ReminderCandidateTask[],
  timezone: string,
): string {
  if (candidates.length === 0) {
    return "Найденные активные задачи-кандидаты: список пуст.";
  }

  const lines = candidates.map((task, index) => {
    const projectLabel = task.parentProjectName
      ? `${task.parentProjectName} / ${task.projectName}`
      : task.projectName;
    const dueInfo = task.dueDate
      ? `, срок: ${task.dueDate}${task.dueTime ? ` ${task.dueTime}` : ""}`
      : "";
    const assigneeInfo = task.assignee ? `, исполнитель: ${task.assignee}` : "";
    const descriptionInfo = task.description ? `, детали: ${task.description.slice(0, 140)}` : "";
    const reminderInfo = task.existingReminder
      ? `, текущее напоминание: ${formatLocalDateTime(task.existingReminder.remindAt, timezone)}`
      : "";
    return `${index + 1}. id: ${task.id} | «${task.title}» | проект: ${projectLabel}${dueInfo}${assigneeInfo}${descriptionInfo}${reminderInfo}`;
  });

  return `Найденные активные задачи-кандидаты:\n${lines.join("\n")}`;
}

function buildReminderCreateUserMessage(
  context: ActionHandlerContext,
  candidates: readonly ReminderCandidateTask[],
): string {
  const calendar = buildCalendar(context.now, context.timezone);
  const sections: string[] = [];

  const formattedContext = formatRecentContextForPrompt(context.recentContext);
  if (formattedContext) {
    sections.push(formattedContext);
  }
  sections.push(
    `Текущие дата и время: ${formatLocalDateTime(context.now, context.timezone)} (${context.timezone})`,
  );
  sections.push(formatCalendarForPrompt(calendar, context.timezone));
  sections.push(formatCandidatesForPrompt(candidates, context.timezone));
  sections.push(`Запрос пользователя:\n${context.textAfter}`);

  return sections.join("\n\n");
}

export const reminderCreateHandler: ActionHandler<
  ReminderCandidateTask[],
  ReminderCreateLlmOutput
> = {
  actionType: "reminder.create",
  stageKey: "reminderCreate",
  executionMode: "sequential",

  async retrieve(context) {
    const query = context.router.searchKeywords.trim() || context.textAfter.trim();
    if (!query) return [];

    const searchFn = context.deps.searchTasks ?? searchActiveTasks;
    const remindersRepo = context.deps.reminders ?? remindersRepository;

    try {
      const searchResult = await searchFn({
        query,
        mode: "candidates",
        projectId: context.router.projectId,
        projectCandidateIds: context.router.projectCandidates.map((item) => item.projectId),
        limit: REMINDER_CANDIDATES_LIMIT,
      });

      if (searchResult.items.length === 0) return [];

      const pendingByTask = await remindersRepo.listPendingByTaskIds(
        searchResult.items.map((item) => item.id),
      );

      return searchResult.items.map((item) => {
        const activeReminders = (pendingByTask.get(item.id) ?? []).filter(
          (reminder) => reminder.kind !== "OVERDUE_3_DAYS",
        );
        return {
          ...item,
          existingReminder: activeReminders[0] ?? null,
        };
      });
    } catch (error) {
      const meta = extractErrorMeta(error);
      console.warn(
        "[command-run] reminder candidate retrieval failed, returning empty list:",
        meta.message,
      );
      recordError({
        source: "command_run",
        stage: "reminderCreate.retrieve",
        code: meta.code,
        message: meta.message,
        severity: "error",
        details: meta.details,
      });
      return [];
    }
  },

  async propose(context, candidates) {
    if (!context.deps.callReminderCreateModel) {
      throw new CommandPipelineError("command_failed", "reminderCreate model is not configured");
    }

    const [basePrompt, prompt, reminderRules] = await Promise.all([
      context.prefetchedHandlersBasePrompt !== undefined
        ? Promise.resolve(context.prefetchedHandlersBasePrompt)
        : context.deps.prompts.getByName(COMMAND_PROMPT_NAMES.handlersBase),
      context.prefetchedReminderCreatePrompt !== undefined
        ? Promise.resolve(context.prefetchedReminderCreatePrompt)
        : context.deps.prompts.getByName(COMMAND_PROMPT_NAMES.reminderCreate),
      context.prefetchedReminderRulesPrompt !== undefined
        ? Promise.resolve(context.prefetchedReminderRulesPrompt)
        : context.deps.prompts.getByName(COMMAND_PROMPT_NAMES.reminderRules),
    ]);
    if (!prompt) {
      throw new CommandPipelineError("prompt_not_configured");
    }

    const systemPrompt = [basePrompt?.text, prompt.text, reminderRules?.text]
      .filter((part): part is string => Boolean(part))
      .join("\n\n");

    const messages: ChatMessage[] = [
      { role: "system", content: systemPrompt },
      { role: "user", content: buildReminderCreateUserMessage(context, candidates) },
    ];

    const structured = await callStructuredLlm({
      messages,
      schema: reminderCreateLlmOutputSchema,
      callModel: context.deps.callReminderCreateModel,
      stageLabel: "reminderCreate",
    });

    return {
      draft: structured.data,
      costUsd: structured.costUsd,
      errors: structured.errors,
    };
  },

  validateDraft(context, candidates, draft) {
    return validateReminderDraft({
      draft,
      candidates,
      now: context.now,
      timezone: context.timezone,
    });
  },
};
