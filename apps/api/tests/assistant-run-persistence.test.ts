import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runAssistantRun } from "@/features/assistant/assistant-run";
import type { ValidationRunDeps } from "@/features/assistant/voice-input/validation-run/types";
import type { SttTranscriptionResult } from "@/features/assistant/voice-input/model/types";
import { hashTranscript } from "@/features/assistant/voice-input/lib/finalize/finalize-transcript";

const h = vi.hoisted(() => ({
  assistants: {
    getByKey: vi.fn(),
  },
  runs: {
    createProcessing: vi.fn(),
    updateAfterSpeechToText: vi.fn(),
    updateAfterValidation: vi.fn(),
    failRun: vi.fn(),
    listDone: vi.fn(),
    getDoneById: vi.fn(),
  },
  context: {
    insertInContext: vi.fn(),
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

vi.mock("@/entities/assistant-run/api/assistant-runs.repository", () => ({
  assistantRunsRepository: h.runs,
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

const sttResult: SttTranscriptionResult = {
  text: "привет мир",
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
};

function makeDeps(options?: { rawContent?: string; promptsAvailable?: boolean }): ValidationRunDeps {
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

function makeVoiceInput(options?: {
  sttResult?: SttTranscriptionResult;
  rawContent?: string;
  promptsAvailable?: boolean;
}) {
  const result = options?.sttResult ?? sttResult;
  return {
    source: "voice" as const,
    input: {
      audio: Buffer.from("audio"),
      mimeType: "audio/wav",
      durationMs: 2500,
      stt: { transcribeAudio: async () => result },
      deps: makeDeps({
        rawContent: options?.rawContent,
        promptsAvailable: options?.promptsAvailable,
      }),
    },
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
    createdAt,
    updatedAt: createdAt,
  });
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
  h.runs.failRun.mockResolvedValue(undefined);
  h.context.insertInContext.mockResolvedValue(undefined);
  h.context.listWindowIds.mockResolvedValue(["ctx-1"]);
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
  it("writes voice progress step by step: create(stt) → after STT → after validation → finalize(done)", async () => {
    const result = await runAssistantRun(makeVoiceInput());

    expect(h.assistants.getByKey).toHaveBeenCalledWith("main");
    expect(h.runs.createProcessing).toHaveBeenCalledWith({
      assistantId: "assistant-1",
      source: "voice",
      stage: "stt",
      textBefore: null,
    });

    expect(h.runs.updateAfterSpeechToText).toHaveBeenCalledWith("run-1", {
      textBefore: "привет мир",
      costs: {
        speechToText: {
          providerId: "openrouter",
          modelId: "openai/whisper-large-v3",
          costUsd: 0.0001,
          promptTokens: null,
          completionTokens: null,
          reasoningTokens: null,
          requests: 1,
          routingProvider: "deepinfra",
          durationSeconds: 2.5,
        },
      },
    });

    expect(h.runs.updateAfterValidation).toHaveBeenCalledTimes(1);
    const [validationRunId, validationPayload] = h.runs.updateAfterValidation.mock.calls[0];
    expect(validationRunId).toBe("run-1");
    expect(validationPayload).toMatchObject({
      textAfter: "привет земля",
      llmDiff: [{ input: "мир", replace: "земля" }],
      promptVersion: "2",
      contentHash: hashTranscript("привет земля"),
      pipelineStats: {
        inputSource: "voice",
        stages: { speechToText: "completed", validationRun: "completed" },
      },
    });
    expect(validationPayload.costs.speechToText).toMatchObject({
      modelId: "openai/whisper-large-v3",
      routingProvider: "deepinfra",
      costUsd: 0.0001,
    });
    expect(validationPayload.costs.validationRun).toMatchObject({
      providerId: "claudehub",
      modelId: "deepseek-v4.1-flash-1017",
      costUsd: 0.0002,
      promptTokens: 100,
      completionTokens: 50,
      reasoningTokens: 10,
      requests: 1,
    });
    expect(validationPayload.costs.validationRun.usageByModel).toMatchObject({
      "deepseek-v4.1-flash-1017": { costUsd: 0.0002, requests: 1 },
    });

    expect(h.txState.updateSet).toEqual({
      status: "DONE",
      stage: "done",
      error: null,
    });
    expect(h.context.insertInContext).toHaveBeenCalledWith(expect.anything(), {
      assistantId: "assistant-1",
      runId: "run-1",
      text: "привет земля",
    });
    expect(h.context.listWindowIds).toHaveBeenCalledWith(expect.anything(), "assistant-1", 20);
    expect(h.context.archiveOutsideWindow).toHaveBeenCalledWith(
      expect.anything(),
      "assistant-1",
      ["ctx-1"],
    );

    const callOrder = [
      h.runs.createProcessing.mock.invocationCallOrder[0],
      h.runs.updateAfterSpeechToText.mock.invocationCallOrder[0],
      h.runs.updateAfterValidation.mock.invocationCallOrder[0],
      h.context.insertInContext.mock.invocationCallOrder[0],
    ];
    expect(callOrder).toEqual([...callOrder].sort((left, right) => left - right));

    expect(result).toMatchObject({
      id: "run-1",
      status: "DONE",
      createdAt,
      source: "voice",
      textBefore: "привет мир",
      text: "привет земля",
    });
  });

  it("writes text input text_before at creation and never calls the STT hook", async () => {
    await runAssistantRun({
      source: "text",
      input: { text: "готовый текст", deps: makeDeps({ rawContent: '{"edits":[]}' }) },
    });

    expect(h.runs.createProcessing).toHaveBeenCalledWith({
      assistantId: "assistant-1",
      source: "text",
      stage: "validation",
      textBefore: "готовый текст",
    });
    expect(h.runs.updateAfterSpeechToText).not.toHaveBeenCalled();
    expect(h.runs.updateAfterValidation).toHaveBeenCalledTimes(1);
    expect(h.runs.updateAfterValidation.mock.calls[0][1].costs).not.toHaveProperty("speechToText");
    expect(h.runs.updateAfterValidation.mock.calls[0][1].costs.validationRun).toBeDefined();
    expect(h.txState.updateSet).toEqual({ status: "DONE", stage: "done", error: null });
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
      costs: {
        speechToText: expect.objectContaining({ costUsd: 0.0003 }),
      },
    });
    expect(h.runs.failRun).toHaveBeenCalledWith("run-1", { error: "empty_transcript" });
    expect(h.runs.updateAfterValidation).not.toHaveBeenCalled();
    expect(h.context.insertInContext).not.toHaveBeenCalled();
    expect(h.runs.updateAfterSpeechToText.mock.invocationCallOrder[0]).toBeLessThan(
      h.runs.failRun.mock.invocationCallOrder[0],
    );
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
      }),
    ).rejects.toMatchObject({ code: "stt_failed", statusCode: 502 });

    expect(h.runs.createProcessing).toHaveBeenCalledWith({
      assistantId: "assistant-1",
      source: "voice",
      stage: "stt",
      textBefore: null,
    });
    expect(h.runs.updateAfterSpeechToText).not.toHaveBeenCalled();
    expect(h.runs.failRun).toHaveBeenCalledWith("run-1", { error: "stt_failed" });
  });

  it("marks empty_text with failRun only and keeps text_before from creation", async () => {
    await expect(
      runAssistantRun({
        source: "text",
        input: { text: "вот", deps: makeDeps() },
      }),
    ).rejects.toMatchObject({ code: "empty_text", statusCode: 422 });

    expect(h.runs.createProcessing).toHaveBeenCalledWith({
      assistantId: "assistant-1",
      source: "text",
      stage: "validation",
      textBefore: "вот",
    });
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

  it("treats an already finalized run as idempotent and returns its createdAt", async () => {
    h.txState.updateReturning = [];
    h.txState.existingRow = { createdAt, status: "DONE" };

    const result = await runAssistantRun(makeVoiceInput());

    expect(result.status).toBe("DONE");
    expect(result.createdAt).toBe(createdAt);
    expect(h.context.insertInContext).toHaveBeenCalledTimes(1);
  });
});
