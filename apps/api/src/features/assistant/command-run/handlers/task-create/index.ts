import {
  resolveTaskSearchProjectIds,
  type ActiveProjectForRouting,
} from "@/entities/project/model/types";
import type { SimilarActiveTask } from "@/entities/task/model/types";
import type { ChatMessage } from "@/features/assistant/voice-input/validation-run/llm-run/types";
import { extractErrorMeta, recordError } from "@/shared/lib/error-logger";
import { CommandPipelineError } from "@/shared/lib/errors";
import { buildCalendar, formatCalendarForPrompt } from "../../lib/calendar";
import { formatRecentContextForPrompt } from "../../lib/format-context";
import { formatLocalDateTime } from "../../lib/format-local-time";
import { callStructuredLlm } from "../../lib/structured-llm";
import { COMMAND_PROMPT_NAMES, SIMILAR_TASKS_LIMIT } from "../../model/config";
import { taskCreateLlmOutputSchema } from "../../model/schemas";
import type {
  ActionHandler,
  ActionHandlerContext,
  RouterOutput,
  TaskCreateLlmOutput,
} from "../../model/types";
import { validateTaskDraft } from "./validate-draft";

function formatProjectSection(
  router: RouterOutput,
  projects: readonly ActiveProjectForRouting[],
): string {
  const byId = new Map(projects.map((project) => [project.id, project]));

  if (router.projectId) {
    const selected = byId.get(router.projectId);
    if (selected) {
      const parent = selected.parentId ? (byId.get(selected.parentId) ?? null) : null;
      const lines: string[] = [];

      if (parent) {
        lines.push(`Выбранный подпроект: ${parent.name} / ${selected.name} (${selected.id})`);
        lines.push(`Родительский проект: ${parent.name} (${parent.id})`);
      } else {
        lines.push(`Выбранный проект: ${selected.name} (${selected.id})`);
      }

      const roleSummary = selected.roleSummary?.trim() || parent?.roleSummary?.trim() || null;
      const rules = [parent?.rules?.trim(), selected.rules?.trim()]
        .filter((value): value is string => Boolean(value))
        .filter((value, index, arr) => arr.indexOf(value) === index)
        .join(" ");

      if (roleSummary) {
        lines.push(`Роль и участники контура: ${roleSummary}`);
      }
      if (rules) {
        lines.push(`Правила контура: ${rules}`);
      }

      return lines.join("\n");
    }
  }

  const candidateLines = router.projectCandidates
    .map((candidate) => {
      const project = byId.get(candidate.projectId);
      if (!project) return null;
      const parent = project.parentId ? (byId.get(project.parentId) ?? null) : null;
      const displayName = parent ? `${parent.name} / ${project.name}` : project.name;
      return `- ${displayName} (${project.id}, уверенность: ${candidate.confidence}${candidate.reason ? `, причина: ${candidate.reason}` : ""})`;
    })
    .filter((line): line is string => line !== null);

  if (candidateLines.length > 0) {
    return `Проект не определён однозначно. Кандидаты:\n${candidateLines.join("\n")}`;
  }

  return "Проект: не определён.";
}

function formatSimilarTasksSection(similarTasks: readonly SimilarActiveTask[]): string {
  if (similarTasks.length === 0) {
    return "Похожие активные задачи: не найдены.";
  }

  const lines = similarTasks.map((task) => {
    const dateInfo = task.dueDate ? `, срок: ${task.dueDate}${task.dueTime ? ` ${task.dueTime}` : ""}` : "";
    const assigneeInfo = task.assignee ? `, исполнитель: ${task.assignee}` : "";
    return `- «${task.title}» (id: ${task.id}${dateInfo}${assigneeInfo})`;
  });

  return `Похожие активные задачи (для предотвращения дублей):\n${lines.join("\n")}`;
}

function buildTaskCreateUserMessage(
  context: ActionHandlerContext,
  similarTasks: readonly SimilarActiveTask[],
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
  sections.push(formatProjectSection(context.router, context.projects));
  if (similarTasks.length > 0) {
    sections.push(formatSimilarTasksSection(similarTasks));
  }
  sections.push(`Запрос пользователя:\n${context.textAfter}`);

  return sections.join("\n\n");
}

export const taskCreateHandler: ActionHandler<SimilarActiveTask[], TaskCreateLlmOutput> = {
  actionType: "task.create",
  stageKey: "taskCreate",
  executionMode: "parallel",

  async retrieve(context) {
    const query = context.router.searchKeywords.trim() || context.textAfter.trim();
    if (!query) return [];

    const candidateProjectIds = context.router.projectCandidates.map((item) => item.projectId);
    const projectIds = resolveTaskSearchProjectIds(
      context.router.projectId,
      context.projects,
      candidateProjectIds,
    );

    try {
      if (context.deps.searchTasks) {
        const result = await context.deps.searchTasks({
          query,
          mode: "duplicates",
          projectIds: projectIds.length > 0 ? projectIds : undefined,
          limit: SIMILAR_TASKS_LIMIT,
        });
        return result.items.map((item) => ({
          id: item.id,
          projectId: item.projectId,
          title: item.title,
          assignee: item.assignee,
          dueDate: item.dueDate,
          dueTime: item.dueTime,
          status: item.status,
          score: item.score,
        }));
      }

      return await context.deps.tasks.findSimilarActiveTasks({
        query,
        projectIds: projectIds.length > 0 ? projectIds : undefined,
        limit: SIMILAR_TASKS_LIMIT,
      });
    } catch (error) {
      const meta = extractErrorMeta(error);
      console.warn(
        "[command-run] similar tasks retrieval failed, continuing without matches:",
        meta.message,
      );
      recordError({
        source: "command_run",
        stage: "taskCreate.retrieve",
        code: meta.code,
        message: meta.message,
        severity: "error",
        details: meta.details,
      });
      return [];
    }
  },

  async propose(context, similarTasks) {
    const [basePrompt, prompt, reminderRules] = await Promise.all([
      context.prefetchedHandlersBasePrompt !== undefined
        ? Promise.resolve(context.prefetchedHandlersBasePrompt)
        : context.deps.prompts.getByName(COMMAND_PROMPT_NAMES.handlersBase),
      context.prefetchedTaskCreatePrompt !== undefined
        ? Promise.resolve(context.prefetchedTaskCreatePrompt)
        : context.deps.prompts.getByName(COMMAND_PROMPT_NAMES.taskCreate),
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
      { role: "user", content: buildTaskCreateUserMessage(context, similarTasks) },
    ];

    const structured = await callStructuredLlm({
      messages,
      schema: taskCreateLlmOutputSchema,
      callModel: context.deps.callTaskCreateModel,
      stageLabel: "taskCreate",
    });

    return {
      draft: structured.data,
      costUsd: structured.costUsd,
      errors: structured.errors,
    };
  },

  validateDraft(context, similarTasks, draft) {
    return validateTaskDraft({
      draft,
      router: context.router,
      projects: context.projects,
      similarTasks,
      now: context.now,
      timezone: context.timezone,
    });
  },
};
