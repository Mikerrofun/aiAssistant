import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  state: {
    insertValues: null as Record<string, unknown> | null,
    insertReturning: [] as unknown[],
    updateSet: null as Record<string, unknown> | null,
    updateReturning: [] as unknown[],
  },
}));

vi.mock("@/shared/db/client", () => ({
  getDb: () => ({
    insert: () => ({
      values: (values: Record<string, unknown>) => {
        h.state.insertValues = values;
        return {
          returning: async () => h.state.insertReturning,
        };
      },
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        h.state.updateSet = values;
        return {
          where: () => ({
            returning: async () => h.state.updateReturning,
          }),
        };
      },
    }),
  }),
}));

import { assistantRunsRepository } from "@/entities/assistant-run/api/assistant-runs.repository";

beforeEach(() => {
  h.state.insertValues = null;
  h.state.insertReturning = [];
  h.state.updateSet = null;
  h.state.updateReturning = [{ id: "run-1" }];
});

describe("assistantRunsRepository contracts", () => {
  it("creates a PROCESSING run with source, stage, textBefore, and empty costs", async () => {
    h.state.insertReturning = [{ id: "run-1" }];

    const row = await assistantRunsRepository.createProcessing({
      assistantId: "assistant-1",
      source: "voice",
      stage: "stt",
      textBefore: null,
    });

    expect(h.state.insertValues).toEqual({
      assistantId: "assistant-1",
      status: "PROCESSING",
      source: "voice",
      stage: "stt",
      textBefore: null,
      costs: {},
    });
    expect(row).toEqual({ id: "run-1" });
  });

  it("updates stage validation, text_before, and costs after STT", async () => {
    const costs = {
      speechToText: {
        providerId: "openrouter" as const,
        modelId: "openai/whisper-large-v3",
        costUsd: 0.0001,
        promptTokens: null,
        completionTokens: null,
        reasoningTokens: null,
        requests: 1,
        routingProvider: "deepinfra" as const,
        durationSeconds: 2,
      },
    };

    await assistantRunsRepository.updateAfterSpeechToText("run-1", {
      textBefore: "привет мир",
      costs,
    });

    expect(h.state.updateSet).toEqual({
      stage: "validation",
      textBefore: "привет мир",
      costs,
    });
  });

  it("updates stage saving with validation fields and accumulated costs", async () => {
    const costs = {
      speechToText: {
        providerId: "openrouter" as const,
        modelId: "openai/whisper-large-v3",
        costUsd: 0.0001,
        promptTokens: null,
        completionTokens: null,
        reasoningTokens: null,
        requests: 1,
        routingProvider: "deepinfra" as const,
        durationSeconds: 2,
      },
      validationRun: {
        providerId: "claudehub" as const,
        modelId: "deepseek-v4.1-flash-1017",
        costUsd: 0.0002,
        promptTokens: 100,
        completionTokens: 50,
        reasoningTokens: 10,
        requests: 1,
      },
    };

    await assistantRunsRepository.updateAfterValidation("run-1", {
      textAfter: "привет земля",
      llmDiff: [{ input: "мир", replace: "земля" }],
      promptVersion: "2",
      contentHash: "hash",
      pipelineStats: { inputSource: "voice" },
      costs,
    });

    expect(h.state.updateSet).toEqual({
      stage: "saving",
      textAfter: "привет земля",
      llmDiff: [{ input: "мир", replace: "земля" }],
      promptVersion: "2",
      contentHash: "hash",
      pipelineStats: { inputSource: "voice" },
      costs,
    });
  });

  it("fails the run by writing only status and error", async () => {
    await assistantRunsRepository.failRun("run-1", { error: "empty_text" });

    expect(h.state.updateSet).toEqual({
      status: "FAILED",
      error: "empty_text",
    });
  });

  it("throws when a progress update targets a missing or non-processing run", async () => {
    h.state.updateReturning = [];

    await expect(
      assistantRunsRepository.updateAfterValidation("run-1", {
        textAfter: "текст",
        llmDiff: null,
        promptVersion: "1",
        contentHash: "hash",
        pipelineStats: {},
        costs: {},
      }),
    ).rejects.toThrow("run_not_processing");

    await expect(
      assistantRunsRepository.updateAfterSpeechToText("run-1", {
        textBefore: "текст",
        costs: {},
      }),
    ).rejects.toThrow("run_not_processing");
  });
});
