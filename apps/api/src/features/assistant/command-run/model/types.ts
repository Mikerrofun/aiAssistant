import type {
  AssistantContextEntry,
  ListRecentContextOptions,
} from "@/entities/assistant-context/model/types";
import type {
  PendingActionCandidate,
  ProjectCandidateConfidence,
  ReminderCreatePayload,
  TaskCreatePayload,
} from "@/entities/pending-action/model/types";
import type { ActiveProjectForRouting } from "@/entities/project/model/types";
import type { ReminderDraft, ReminderRecord } from "@/entities/reminder/model/types";
import type {
  FindSimilarTasksInput,
  SearchActiveTasksInput,
  SearchActiveTasksResult,
  SimilarActiveTask,
  TaskPriority,
  TaskSearchResult,
} from "@/entities/task/model/types";
import type { AssistantCostBreakdown, PipelineStats } from "@/features/assistant/models/types";
import type { LlmCallModel } from "@/features/assistant/voice-input/validation-run/llm-run/types";
import type { PromptLookup } from "@/features/assistant/voice-input/validation-run/types";

export type CommandIntent = "task.create" | "reminder.create" | "unknown";
export type SupportedActionIntent = Exclude<CommandIntent, "unknown">;

export type CalendarDay = {
  date: string;
  weekdayRu: string;
  relativeLabel: string | null;
};

export type RouterProjectCandidate = {
  projectId: string;
  confidence: ProjectCandidateConfidence;
  reason: string;
};

export type RouterOutput = {
  intent: CommandIntent;
  projectId: string | null;
  projectCandidates: RouterProjectCandidate[];
  searchKeywords: string;
};

export type TaskCreateLlmOutput = {
  title: string | null;
  description: string | null;
  owner?: string | null;
  assignee?: string | null;
  nextStep?: string | null;
  dueDate: string | null;
  dueTime: string | null;
  dateApproximate: boolean;
  priority: TaskPriority;
  reminder?: ReminderDraft | null;
  clarificationQuestion: string | null;
};

export type ReminderCreateLlmOutput = {
  taskId: string | null;
  candidateTaskIds: string[];
  clarificationQuestion: string | null;
  reminder?: ReminderDraft | null;
};

export type ReminderCandidateTask = TaskSearchResult & {
  existingReminder: ReminderRecord | null;
};

export type TaskCreateProposal = {
  actionType: "task.create";
  status: "PENDING" | "NEEDS_CLARIFICATION";
  payload: TaskCreatePayload;
  candidates: PendingActionCandidate[];
  clarificationQuestion: string | null;
  expiresAt: Date;
  assistantSummary: string;
};

export type ReminderCreateProposal = {
  actionType: "reminder.create";
  status: "PENDING" | "NEEDS_CLARIFICATION";
  payload: ReminderCreatePayload;
  candidates: PendingActionCandidate[];
  clarificationQuestion: string | null;
  expiresAt: Date;
  assistantSummary: string;
};

export type CommandProposal = TaskCreateProposal | ReminderCreateProposal;

export type CommandRunStageObserver = (
  stage: "proposing",
  partialCosts: AssistantCostBreakdown,
) => Promise<void> | void;

export type CommandRunPrefetchedData = {
  projects?: ActiveProjectForRouting[];
  recentContext?: AssistantContextEntry[];
  routerPrompt?: PromptLookup | null;
  handlersBasePrompt?: PromptLookup | null;
  taskCreatePrompt?: PromptLookup | null;
  reminderCreatePrompt?: PromptLookup | null;
  reminderRulesPrompt?: PromptLookup | null;
};

export type CommandRunInput = {
  assistantId: string;
  contextTtlMinutes: number;
  textAfter: string;
  now?: Date;
  timezone?: string;
  onStageChange?: CommandRunStageObserver;
  prefetched?: CommandRunPrefetchedData;
};

export type CommandPromptRepository = {
  getByName: (name: string) => Promise<PromptLookup | null>;
};

export type CommandRunDeps = {
  prompts: CommandPromptRepository;
  projects: {
    listActiveForRouting: () => Promise<ActiveProjectForRouting[]>;
  };
  context: {
    listRecentInContext: (
      assistantId: string,
      options: ListRecentContextOptions,
    ) => Promise<AssistantContextEntry[]>;
  };
  tasks: {
    findSimilarActiveTasks: (input: FindSimilarTasksInput) => Promise<SimilarActiveTask[]>;
  };
  searchTasks?: (input: SearchActiveTasksInput) => Promise<SearchActiveTasksResult>;
  reminders?: {
    listPendingByTaskIds: (taskIds: readonly string[]) => Promise<Map<string, ReminderRecord[]>>;
  };
  callRouterModel: LlmCallModel;
  callTaskCreateModel: LlmCallModel;
  callReminderCreateModel?: LlmCallModel;
};

export type ActionHandlerContext = {
  textAfter: string;
  router: RouterOutput;
  projects: ActiveProjectForRouting[];
  recentContext: AssistantContextEntry[];
  now: Date;
  timezone: string;
  deps: CommandRunDeps;
  costs: AssistantCostBreakdown;
  onStageChange?: CommandRunStageObserver;
  prefetchedHandlersBasePrompt?: PromptLookup | null;
  prefetchedTaskCreatePrompt?: PromptLookup | null;
  prefetchedReminderCreatePrompt?: PromptLookup | null;
  prefetchedReminderRulesPrompt?: PromptLookup | null;
};

export type ActionHandlerProposeResult<TDraft> = {
  draft: TDraft;
  costUsd: number | null;
  errors: string[];
};

export type ActionHandler<TRetrieved = unknown, TDraft = unknown> = {
  actionType: SupportedActionIntent;
  stageKey: "taskCreate" | "reminderCreate";
  // "parallel" overlaps retrieve() with propose() (task.create); "sequential" runs
  // retrieve() before propose() so LLM sees candidate rows (reminder.create).
  executionMode?: "parallel" | "sequential";
  retrieve: (context: ActionHandlerContext) => Promise<TRetrieved>;
  propose: (
    context: ActionHandlerContext,
    retrieved: TRetrieved,
  ) => Promise<ActionHandlerProposeResult<TDraft>>;
  validateDraft: (
    context: ActionHandlerContext,
    retrieved: TRetrieved,
    draft: TDraft,
  ) => CommandProposal;
};

export type CommandRunResult = {
  outcome: "proposed" | "ignored";
  intent: CommandIntent;
  router: RouterOutput;
  proposal: CommandProposal | null;
  costs: AssistantCostBreakdown;
  pipelineStats: PipelineStats;
};
