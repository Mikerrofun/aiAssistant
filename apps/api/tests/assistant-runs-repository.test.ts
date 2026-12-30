import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  billing: {
    chargeRunCostDelta: vi.fn(),
  },
  state: {
    insertValues: null as Record<string, unknown> | null,
    insertReturning: [] as unknown[],
    updateSet: null as Record<string, unknown> | null,
    updateReturning: [] as unknown[],
    selectFields: null as Record<string, unknown> | null,
    selectRows: [] as unknown[],
    selectLimit: null as number | null,
  },
}));

vi.mock("@/entities/billing/api/billing.repository", () => ({
  billingRepository: h.billing,
}));

vi.mock("@/shared/db/client", () => {
  const db = {
    select: (fields: Record<string, unknown>) => {
      h.state.selectFields = fields;
      return {
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: async (limit: number) => {
                h.state.selectLimit = limit;
                return h.state.selectRows;
              },
            }),
          }),
        }),
      };
    },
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
    transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(db),
  };
  return { getDb: () => db };
});

import { assistantRunsRepository } from "@/entities/assistant-run/api/assistant-runs.repository";

beforeEach(() => {
  h.billing.chargeRunCostDelta.mockReset();
  h.billing.chargeRunCostDelta.mockResolvedValue(0);
  h.state.insertValues = null;
  h.state.insertReturning = [];
  h.state.updateSet = null;
  h.state.updateReturning = [{ id: "run-1" }];
  h.state.selectFields = null;
  h.state.selectRows = [];
  h.state.selectLimit = null;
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
    const costs = { speechToText: 0.0001 };

    await assistantRunsRepository.updateAfterSpeechToText("run-1", {
      textBefore: "привет мир",
      costs,
    });

    expect(h.state.updateSet).toEqual({
      stage: "validation",
      textBefore: "привет мир",
      costs,
    });
    expect(h.billing.chargeRunCostDelta).toHaveBeenCalledWith(expect.anything(), "run-1", costs);
  });

  it("updates stage routing with validation fields and accumulated costs", async () => {
    const costs = { speechToText: 0.0001, validationRun: 0.0002 };

    await assistantRunsRepository.updateAfterValidation("run-1", {
      textAfter: "привет земля",
      llmDiff: [{ input: "мир", replace: "земля" }],
      promptVersion: "2",
      contentHash: "hash",
      pipelineStats: { validationRun: ["llm_partial_edits"] },
      costs,
    });

    expect(h.state.updateSet).toEqual({
      stage: "routing",
      textAfter: "привет земля",
      llmDiff: [{ input: "мир", replace: "земля" }],
      promptVersion: "2",
      contentHash: "hash",
      pipelineStats: { validationRun: ["llm_partial_edits"] },
      costs,
    });
  });

  it("updates stage and accumulated costs via updateStageAndCosts", async () => {
    const costs = { speechToText: 0.0001, validationRun: 0.0002, commandRouter: 0.0003 };

    await assistantRunsRepository.updateStageAndCosts("run-1", {
      stage: "proposing",
      costs,
    });

    expect(h.state.updateSet).toEqual({
      stage: "proposing",
      costs,
    });
    expect(h.billing.chargeRunCostDelta).toHaveBeenCalledWith(expect.anything(), "run-1", costs);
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

  it("lists run history with minimal fields including costs and applies limit", async () => {
    const createdAt = new Date("2026-12-24T08:00:00.000Z");
    h.state.selectRows = [
      {
        id: "run-1",
        source: "voice",
        stage: "done",
        status: "DONE",
        text: "готовый текст",
        error: null,
        costs: { speechToText: 0.0001 },
        createdAt,
      },
    ];

    const rows = await assistantRunsRepository.listHistory("assistant-1", 25);

    expect(Object.keys(h.state.selectFields ?? {})).toEqual([
      "id",
      "source",
      "stage",
      "status",
      "text",
      "error",
      "costs",
      "createdAt",
    ]);
    expect(h.state.selectLimit).toBe(25);
    expect(rows).toEqual(h.state.selectRows);
  });

  it("lists billing operations and computes totalCostUsd and billedCostUsd", async () => {
    const createdAt = new Date("2026-12-24T08:00:00.000Z");
    h.state.selectRows = [
      {
        id: "run-2",
        source: "voice",
        stage: "done",
        status: "DONE",
        text: "задача",
        error: null,
        costs: { speechToText: 0.0001, validationRun: 0.0002, commandRouter: 0.0003 },
        billedCostUsd: "0.000600",
        createdAt,
      },
    ];

    const rows = await assistantRunsRepository.listBillingOperations("assistant-1", 30);

    expect(h.state.selectLimit).toBe(30);
    expect(rows).toEqual([
      {
        id: "run-2",
        source: "voice",
        stage: "done",
        status: "DONE",
        text: "задача",
        error: null,
        costs: { speechToText: 0.0001, validationRun: 0.0002, commandRouter: 0.0003 },
        totalCostUsd: 0.0006,
        billedCostUsd: 0.0006,
        createdAt,
      },
    ]);
  });
});
