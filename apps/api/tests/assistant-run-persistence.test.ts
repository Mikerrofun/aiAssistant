import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runAssistantRun } from "@/features/assistant/assistant-run";
import type { CommandRunDeps } from "@/features/assistant/command-run/model/types";
import type { ValidationRunDeps } from "@/features/assistant/voice-input/validation-run/types";
import type { SttTranscriptionResult } from "@/features/assistant/voice-input/model/types";
import { hashTranscript } from "@/features/assistant/voice-input/lib/finalize/finalize-transcript";

const h = vi.hoisted(() => ({
  assistants: {
    getByKey: vi.fn(),
  },
  userSettings: {
    getTimezone: vi.fn(),
  },
  billing: {
    chargeRunCostDelta: vi.fn(),
  },
  runs: {
    createProcessing: vi.fn(),
    updateAfterSpeechToText: vi.fn(),
    updateAfterValidation: vi.fn(),
    updateStageAndCosts: vi.fn(),
    failRun: vi.fn(),
    listDone: vi.fn(),
    getDoneById: vi.fn(),
  },
  pendingActions: {
    findByRunId: vi.fn(),
    create: vi.fn(),
  },
  context: {
    insertInContext: vi.fn(),
    listRecentInContext: vi.fn(),
    listWindowIds: vi.fn(),
    archiveOutsideWindow: vi.fn(),
  },
  txState: {
    updateSet: null as Record<string, unknown> | null,
    updateReturning: [] as unknown[],
    existingRow: null as { createdAt: Date; status: string } | null,
    failTransaction: false,
  },
}));

vi.mock("@/entities/assistant/api/assistants.repository", () => ({
  assistantsRepository: h.assistants,
}));

vi.mock("@/entities/user-settings/api/user-settings.repository", () => ({
  userSettingsRepository: h.userSettings,
}));

vi.mock("@/entities/billing/api/billing.repository", () => ({
  billingRepository: h.billing,
}));

vi.mock("@/entities/assistant-run/api/assistant-runs.repository", () => ({
  assistantRunsRepository: h.runs,
}));

vi.mock("@/entities/pending-action/api/pending-actions.repository", () => ({
  pendingActionsRepository: h.pendingActions,
}));

vi.mock("@/entities/assistant-context/api/assistant-context.repository", () => ({
  assistantContextRepository: h.context,
}));

vi.mock("@/shared/db/client", () => ({
  getDb: () => ({
    transaction: async (callback: (tx: any) => Promise<unknown>) => {
      if (h.txState.failTransaction) {
        throw new Error("db down");
      }
      const tx = {
        update: () => ({
          set: (values: Record<string, unknown>) => {
            h.txState.updateSet = values;
            return {
              where: () => ({
                returning: async () => h.txState.updateReturning,
              }),
            };
          },
        }),
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => (h.txState.existingRow ? [h.txState.existingRow] : []),
            }),
          }),
        }),
      };
      return callback(tx);
    },
  }),
  closeDb: vi.fn(),
}));

const createdAt = new Date("2026-01-02T03:04:05.000Z");

const longTranscript =
  "привет мир это достаточно длинная фраза для проверки этапа валидации через языковую модель без пропуска по длине";

const sttResult: SttTranscriptionResult = {
  text: longTranscript,
  modelId: "openai/whisper-large-v3",
  providerId: "openrouter",
  routingProvider: "deepinfra",
  usage: {
    costUsd: 0.0001,
    promptTokens: null,
    completionTokens: null,
    reasoningTokens: null,
    durationSeconds: 2.5,
  },
  requests: 1,
  attemptedProviders: ["deepinfra"],
  errors: [],
};

function makeValidationDeps(options?: {
  rawContent?: string;
  promptsAvailable?: boolean;
}): ValidationRunDeps {
  return {
    prompts: {
      getByName: async () =>
        options?.promptsAvailable === false ? null : { text: "prompt", fileVersion: "2" },
    },
    callModel: async () => ({
      rawContent: options?.rawContent ?? '{"edits":[{"input":"мир","replace":"земля"}]}',
      model: "deepseek-v4.1-flash-1017",
      usage: {
        costUsd: 0.0002,
        promptTokens: 100,
        completionTokens: 50,
        reasoningTokens: 10,
      },
    }),
  };
}

function makeCommandDeps(options?: {
  intent?: "task.create" | "unknown";
  failRouter?: boolean;
  missingPrompt?: boolean;
}): CommandRunDeps {
  const intent = options?.intent ?? "task.create";
  return {
    prompts: {
      getByName: async (name) =>
        options?.missingPrompt ? null : { text: `prompt:${name}`, fileVersion: "1" },
    },
    projects: {
      listActiveForRouting: async () => [
        {
          id: "proj-1",
          parentId: null,
          slug: "repair",
          name: "Ремонт",
          description: "Квартира",
          profile: "Ремонт, подрядчики, материалы",
          roleSummary: "Ольга — заказчик",
          rules: "Не объединять с Дом и семья.",
          priority: "P1",
          lifecycle: "TEMPORARY",
        },
      ],
    },
    context: {
      listRecentInContext: async () => [],
    },
    tasks: {
      findSimilarActiveTasks: async () => [],
    },
    callRouterModel: async () => {
      if (options?.failRouter) {
        throw new Error("router down");
      }
      return {
        rawContent: JSON.stringify({
          intent,
          projectId: intent === "task.create" ? "proj-1" : null,
          projectCandidates: [],
          searchKeywords: intent === "task.create" ? "ремонт плитка" : "",
        }),
        model: "deepseek/deepseek-v4.1-flash-1214",
        usage: { costUsd: 0.0003, promptTokens: 120, completionTokens: 40, reasoningTokens: 0 },
      };
    },
    callTaskCreateModel: async () => ({
      rawContent: JSON.stringify({
        title: "Купить плитку в ванную",
        description: null,
        dueDate: "2026-12-31",
        dueTime: "15:00",
        dateApproximate: false,
        priority: "NORMAL",
        clarificationQuestion: null,
      }),
      model: "deepseek/deepseek-v4.1-flash-1214",
      usage: { costUsd: 0.0004, promptTokens: 180, completionTokens: 70, reasoningTokens: 0 },
    }),
  };
}

function makeVoiceInput(options?: {
  sttResult?: SttTranscriptionResult;
  rawContent?: string;
  promptsAvailable?: boolean;
  commandDeps?: CommandRunDeps;
}) {
  const result = options?.sttResult ?? sttResult;
  return {
    source: "voice" as const,
    input: {
      audio: Buffer.from("audio"),
      mimeType: "audio/wav",
      durationMs: 2500,
      stt: { transcribeAudio: async () => result },
      deps: makeValidationDeps({
        rawContent: options?.rawContent,
        promptsAvailable: options?.promptsAvailable,
      }),
    },
    commandDeps: options?.commandDeps ?? makeCommandDeps(),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});

  h.assistants.getByKey.mockResolvedValue({
    id: "assistant-1",
    key: "main",
    name: "AI-ассистент",
    promptVersion: "1",
    tools: [],
    contextTtlMinutes: 180,
    createdAt,
    updatedAt: createdAt,
  });
  h.userSettings.getTimezone.mockResolvedValue("Europe/Moscow");
  h.billing.chargeRunCostDelta.mockResolvedValue(0);
  h.runs.createProcessing.mockResolvedValue({
    id: "run-1",
    assistantId: "assistant-1",
    source: "voice",
    stage: "stt",
    status: "PROCESSING",
    promptVersion: null,
    textBefore: null,
    textAfter: null,
    llmDiff: null,
    contentHash: null,
    error: null,
    pipelineStats: null,
    costs: {},
    createdAt,
  });
  h.runs.updateAfterSpeechToText.mockResolvedValue(undefined);
  h.runs.updateAfterValidation.mockResolvedValue(undefined);
  h.runs.updateStageAndCosts.mockResolvedValue(undefined);
  h.runs.failRun.mockResolvedValue(undefined);
  h.pendingActions.findByRunId.mockResolvedValue(null);
  h.pendingActions.create.mockResolvedValue({ id: "pa-1" });
  h.context.insertInContext.mockResolvedValue(undefined);
  h.context.listWindowIds.mockResolvedValue(["ctx-1", "ctx-2"]);
  h.context.archiveOutsideWindow.mockResolvedValue(undefined);

  h.txState.updateSet = null;
  h.txState.updateReturning = [{ createdAt }];
  h.txState.existingRow = null;
  h.txState.failTransaction = false;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("runAssistantRun persistence lifecycle", () => {
  it("writes voice progress step by step: stt → validation → routing → proposing → saving → done with pending_action and USER/ASSISTANT context", async () => {
    const result = await runAssistantRun(makeVoiceInput());

    expect(h.assistants.getByKey).toHaveBeenCalledWith("main");
    expect(h.runs.createProcessing).toHaveBeenCalledWith({
      assistantId: "assistant-1",
      source: "voice",
      stage: "stt",
      textBefore: null,
    });

    expect(h.runs.updateAfterSpeechToText).toHaveBeenCalledWith("run-1", {
      textBefore: longTranscript,
      costs: { speechToText: 0.0001 },
    });

    const expectedAfter = longTranscript.replace("мир", "земля");
    expect(h.runs.updateAfterValidation).toHaveBeenCalledTimes(1);
    const [validationRunId, validationPayload] = h.runs.updateAfterValidation.mock.calls[0];
    expect(validationRunId).toBe("run-1");
    expect(validationPayload).toMatchObject({
      textAfter: expectedAfter,
      llmDiff: [{ input: "мир", replace: "земля" }],
      promptVersion: "2",
      contentHash: hashTranscript(expectedAfter),
      pipelineStats: null,
      costs: { speechToText: 0.0001, validationRun: 0.0002 },
    });

    expect(h.runs.updateStageAndCosts).toHaveBeenCalledTimes(1);
    expect(h.runs.updateStageAndCosts).toHaveBeenCalledWith("run-1", {
      stage: "proposing",
      costs: { speechToText: 0.0001, validationRun: 0.0002, commandRouter: 0.0003 },
    });

    expect(h.txState.updateSet).toEqual({
      status: "DONE",
      stage: "done",
      error: null,
      costs: {
        speechToText: 0.0001,
        validationRun: 0.0002,
        commandRouter: 0.0003,
        taskCreate: 0.0004,
      },
      pipelineStats: null,
    });
    expect(h.billing.chargeRunCostDelta).toHaveBeenCalledWith(expect.anything(), "run-1", {
      speechToText: 0.0001,
      validationRun: 0.0002,
      commandRouter: 0.0003,
      taskCreate: 0.0004,
    });

    expect(h.pendingActions.create).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        assistantId: "assistant-1",
        runId: "run-1",
        actionType: "task.create",
        status: "PENDING",
      }),
    );

    expect(h.context.insertInContext).toHaveBeenCalledTimes(2);
    expect(h.context.insertInContext).toHaveBeenNthCalledWith(1, expect.anything(), {
      assistantId: "assistant-1",
      runId: "run-1",
      role: "USER",
      text: expectedAfter,
      pendingActionId: "pa-1",
      metadata: { intent: "task.create", projectId: "proj-1" },
    });
    expect(h.context.insertInContext).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      expect.objectContaining({
        assistantId: "assistant-1",
        runId: "run-1",
        role: "ASSISTANT",
        pendingActionId: "pa-1",
        metadata: {
          intent: "task.create",
          actionType: "task.create",
          status: "PENDING",
          projectId: "proj-1",
        },
      }),
    );

    expect(h.context.listWindowIds).toHaveBeenCalledWith(expect.anything(), "assistant-1", 20);
    expect(h.context.archiveOutsideWindow).toHaveBeenCalledWith(
      expect.anything(),
      "assistant-1",
      ["ctx-1", "ctx-2"],
    );

    const callOrder = [
      h.runs.createProcessing.mock.invocationCallOrder[0],
      h.runs.updateAfterSpeechToText.mock.invocationCallOrder[0],
      h.runs.updateAfterValidation.mock.invocationCallOrder[0],
      h.runs.updateStageAndCosts.mock.invocationCallOrder[0],
      h.pendingActions.create.mock.invocationCallOrder[0],
      h.context.insertInContext.mock.invocationCallOrder[0],
    ];
    expect(callOrder).toEqual([...callOrder].sort((left, right) => left - right));

    expect(result).toMatchObject({
      id: "run-1",
      status: "DONE",
      createdAt,
      source: "voice",
      textBefore: longTranscript,
      text: expectedAfter,
      pendingActionId: "pa-1",
    });
  });

  it("finishes in DONE without pending_action and with only USER context when intent=unknown", async () => {
    const result = await runAssistantRun({
      source: "text",
      input: { text: "готовый текст", deps: makeValidationDeps({ rawContent: '{"edits":[]}' }) },
      commandDeps: makeCommandDeps({ intent: "unknown" }),
    });

    expect(h.runs.createProcessing).toHaveBeenCalledWith({
      assistantId: "assistant-1",
      source: "text",
      stage: "validation",
      textBefore: "готовый текст",
    });
    expect(h.runs.updateAfterSpeechToText).not.toHaveBeenCalled();
    expect(h.pendingActions.create).not.toHaveBeenCalled();
    expect(h.context.insertInContext).toHaveBeenCalledTimes(1);
    expect(h.context.insertInContext).toHaveBeenCalledWith(expect.anything(), {
      assistantId: "assistant-1",
      runId: "run-1",
      role: "USER",
      text: "готовый текст",
      pendingActionId: null,
      metadata: { intent: "unknown", projectId: null },
    });
    expect(h.txState.updateSet).toEqual({
      status: "DONE",
      stage: "done",
      error: null,
      costs: { commandRouter: 0.0003 },
      pipelineStats: null,
    });
    expect(result.pendingActionId).toBeNull();
  });

  it("persists validation fields and costs before failing with command_failed when CommandRun fails", async () => {
    await expect(
      runAssistantRun(
        makeVoiceInput({
          commandDeps: makeCommandDeps({ failRouter: true }),
        }),
      ),
    ).rejects.toMatchObject({ code: "command_failed", statusCode: 500 });

    expect(h.runs.updateAfterValidation).toHaveBeenCalledTimes(1);
    expect(h.runs.failRun).toHaveBeenCalledWith("run-1", { error: "command_failed" });
    expect(h.pendingActions.create).not.toHaveBeenCalled();
    expect(h.context.insertInContext).not.toHaveBeenCalled();
  });

  it("persists text_before and STT cost before failing with empty_transcript", async () => {
    await expect(
      runAssistantRun(
        makeVoiceInput({
          sttResult: {
            ...sttResult,
            text: "...",
            usage: { ...sttResult.usage, costUsd: 0.0003 },
          },
        }),
      ),
    ).rejects.toMatchObject({ code: "empty_transcript", statusCode: 422 });

    expect(h.runs.updateAfterSpeechToText).toHaveBeenCalledWith("run-1", {
      textBefore: "...",
      costs: { speechToText: 0.0003 },
    });
    expect(h.runs.failRun).toHaveBeenCalledWith("run-1", { error: "empty_transcript" });
    expect(h.runs.updateAfterValidation).not.toHaveBeenCalled();
    expect(h.context.insertInContext).not.toHaveBeenCalled();
  });

  it("marks stt_failed without writing text_before or costs", async () => {
    await expect(
      runAssistantRun({
        source: "voice",
        input: {
          audio: Buffer.from("audio"),
          mimeType: "audio/wav",
          stt: {
            transcribeAudio: async () => {
              throw new Error("stt down");
            },
          },
        },
        commandDeps: makeCommandDeps(),
      }),
    ).rejects.toMatchObject({ code: "stt_failed", statusCode: 502 });

    expect(h.runs.updateAfterSpeechToText).not.toHaveBeenCalled();
    expect(h.runs.failRun).toHaveBeenCalledWith("run-1", { error: "stt_failed" });
  });

  it("marks empty_text with failRun only and keeps text_before from creation", async () => {
    await expect(
      runAssistantRun({
        source: "text",
        input: { text: "вот", deps: makeValidationDeps() },
        commandDeps: makeCommandDeps(),
      }),
    ).rejects.toMatchObject({ code: "empty_text", statusCode: 422 });

    expect(h.runs.failRun).toHaveBeenCalledWith("run-1", { error: "empty_text" });
    expect(h.runs.updateAfterValidation).not.toHaveBeenCalled();
  });

  it("marks prompt_not_configured after STT progress was already saved", async () => {
    await expect(
      runAssistantRun(makeVoiceInput({ promptsAvailable: false })),
    ).rejects.toMatchObject({ code: "prompt_not_configured", statusCode: 500 });

    expect(h.runs.updateAfterSpeechToText).toHaveBeenCalledTimes(1);
    expect(h.runs.failRun).toHaveBeenCalledWith("run-1", { error: "prompt_not_configured" });
    expect(h.runs.updateAfterValidation).not.toHaveBeenCalled();
  });

  it("keeps validation fields and costs when the final transaction fails and marks save_failed", async () => {
    h.txState.failTransaction = true;

    await expect(runAssistantRun(makeVoiceInput())).rejects.toMatchObject({
      code: "save_failed",
      statusCode: 500,
    });

    expect(h.runs.updateAfterValidation).toHaveBeenCalledTimes(1);
    expect(h.runs.failRun).toHaveBeenCalledWith("run-1", { error: "save_failed" });
    expect(h.context.insertInContext).not.toHaveBeenCalled();
  });

  it("treats an already finalized run as idempotent without inserting duplicate pending_actions", async () => {
    h.txState.updateReturning = [];
    h.txState.existingRow = { createdAt, status: "DONE" };
    h.pendingActions.findByRunId.mockResolvedValue({ id: "pa-existing" });

    const result = await runAssistantRun(makeVoiceInput());

    expect(result.status).toBe("DONE");
    expect(result.createdAt).toBe(createdAt);
    expect(result.pendingActionId).toBe("pa-existing");
    expect(h.pendingActions.create).not.toHaveBeenCalled();
    expect(h.context.insertInContext).toHaveBeenCalledTimes(2);
  });
});
