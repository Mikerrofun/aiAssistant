import type { AssistantContextEntry } from "@/entities/assistant-context/model/types";
import type { ActiveProjectForRouting } from "@/entities/project/model/types";
import type { ChatMessage, LlmCallModel } from "@/features/assistant/voice-input/validation-run/llm-run/types";
import { CommandPipelineError } from "@/shared/lib/errors";
import { formatProjectsForPrompt, formatRecentContextForPrompt } from "../lib/format-context";
import { callStructuredLlm } from "../lib/structured-llm";
import { COMMAND_PROMPT_NAMES } from "../model/config";
import { routerOutputSchema } from "../model/schemas";
import type { PromptLookup } from "@/features/assistant/voice-input/validation-run/types";
import type {
  CommandPromptRepository,
  RouterOutput,
  RouterProjectCandidate,
} from "../model/types";

export type RunRouterInput = {
  textAfter: string;
  projects: readonly ActiveProjectForRouting[];
  recentContext: readonly AssistantContextEntry[];
  prompts: CommandPromptRepository;
  callModel: LlmCallModel;
  prefetchedPrompt?: PromptLookup | null;
};

export type RunRouterResult = {
  router: RouterOutput;
  costUsd: number | null;
  errors: string[];
};

function buildRouterUserMessage(
  textAfter: string,
  projects: readonly ActiveProjectForRouting[],
  recentContext: readonly AssistantContextEntry[],
): string {
  const sections: string[] = [];
  const formattedContext = formatRecentContextForPrompt(recentContext);
  if (formattedContext) {
    sections.push(formattedContext);
  }
  sections.push(formatProjectsForPrompt(projects));
  sections.push(`Запрос пользователя:\n${textAfter}`);
  return sections.join("\n\n");
}

function sanitizeRouterProjects(
  raw: RouterOutput,
  projects: readonly ActiveProjectForRouting[],
): RouterOutput {
  const validProjectIds = new Set(projects.map((project) => project.id));

  const projectId = raw.projectId && validProjectIds.has(raw.projectId) ? raw.projectId : null;

  const seen = new Set<string>();
  const projectCandidates: RouterProjectCandidate[] = [];
  for (const candidate of raw.projectCandidates) {
    if (!validProjectIds.has(candidate.projectId) || seen.has(candidate.projectId)) continue;
    seen.add(candidate.projectId);
    projectCandidates.push(candidate);
    if (projectCandidates.length >= 2) break;
  }

  return {
    intent: raw.intent,
    projectId,
    projectCandidates,
    searchKeywords: raw.searchKeywords.trim(),
  };
}

export async function runRouter(input: RunRouterInput): Promise<RunRouterResult> {
  const prompt =
    input.prefetchedPrompt !== undefined
      ? input.prefetchedPrompt
      : await input.prompts.getByName(COMMAND_PROMPT_NAMES.router);
  if (!prompt) {
    throw new CommandPipelineError("prompt_not_configured");
  }

  const messages: ChatMessage[] = [
    { role: "system", content: prompt.text },
    {
      role: "user",
      content: buildRouterUserMessage(input.textAfter, input.projects, input.recentContext),
    },
  ];

  const structured = await callStructuredLlm({
    messages,
    schema: routerOutputSchema,
    callModel: input.callModel,
    stageLabel: "commandRouter",
  });

  return {
    router: sanitizeRouterProjects(structured.data, input.projects),
    costUsd: structured.costUsd,
    errors: structured.errors,
  };
}
