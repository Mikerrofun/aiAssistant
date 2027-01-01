import { afterEach, describe, expect, it, vi } from "vitest";
import {
  backfillMissingActiveTaskEmbeddings,
  ensureTaskEmbedding,
} from "@/entities/task/api/task-embeddings.service";
import { searchActiveTasks } from "@/entities/task/api/task-search.service";
import { TASK_BASE_COLUMNS } from "@/entities/task/api/tasks.repository";
import { fuseTaskSearchWithRrf } from "@/entities/task/lib/rrf";
import {
  buildTaskEmbeddingText,
  computeTaskEmbeddingHash,
  hasTaskEmbeddingInputChanged,
} from "@/entities/task/lib/task-embedding-text";
import type { TaskEmbeddingSourceRecord, TaskSearchResult } from "@/entities/task/model/types";
import { getEmbeddingConfig, TASK_EMBEDDING_DIMENSIONS } from "@/shared/lib/env";
import { ConfigError } from "@/shared/lib/errors";

const SAMPLE_MODEL = "qwen/qwen3-embedding-8b";
const SAMPLE_CONFIG = {
  baseUrl: "https://openrouter.ai/api/v1",
  apiKey: "test-embed-key",
  model: SAMPLE_MODEL,
  dimensions: TASK_EMBEDDING_DIMENSIONS,
  timeoutMs: 5000,
  retryAttempts: 1,
};

function makeSource(overrides?: Partial<TaskEmbeddingSourceRecord>): TaskEmbeddingSourceRecord {
  return {
    id: "task-1",
    projectId: "proj-1",
    projectName: "ЭДАС",
    parentProjectId: "root-1",
    parentProjectName: "Extract",
    title: "Согласовать медиаплан",
    description: "Бюджет на 2027 год",
    assignee: "Иван",
    embeddingModel: null,
    embeddingContentHash: null,
    hasEmbedding: false,
    ...overrides,
  };
}

function makeSearchResult(overrides?: Partial<TaskSearchResult>): TaskSearchResult {
  return {
    id: "task-1",
    projectId: "proj-1",
    projectName: "ЭДАС",
    parentProjectId: null,
    parentProjectName: null,
    title: "Согласовать медиаплан",
    description: null,
    assignee: null,
    dueDate: "2027-01-10",
    dueTime: "15:00",
    status: "IN_PROGRESS",
    score: 0.7,
    searchSource: "text",
    ...overrides,
  };
}

describe("embedding config and safe projections", () => {
  const originalEmbedKey = process.env.OPENROUTER_EMBEDING_KEY;
  const originalApiKey = process.env.OPENROUTER_API_KEY;
  const originalBaseUrl = process.env.OPENROUTER_BASE_URL;

  afterEach(() => {
    if (originalEmbedKey === undefined) delete process.env.OPENROUTER_EMBEDING_KEY;
    else process.env.OPENROUTER_EMBEDING_KEY = originalEmbedKey;
    if (originalApiKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = originalApiKey;
    if (originalBaseUrl === undefined) delete process.env.OPENROUTER_BASE_URL;
    else process.env.OPENROUTER_BASE_URL = originalBaseUrl;
  });

  it("reads OPENROUTER_EMBEDING_KEY (not OPENROUTER_API_KEY) and uses 4096 dims", () => {
    process.env.OPENROUTER_API_KEY = "llm-only-key";
    delete process.env.OPENROUTER_EMBEDING_KEY;
    expect(() => getEmbeddingConfig()).toThrow(ConfigError);

    process.env.OPENROUTER_EMBEDING_KEY = "dedicated-embed-key";
    delete process.env.OPENROUTER_BASE_URL;
    const cfg = getEmbeddingConfig();
    expect(cfg.apiKey).toBe("dedicated-embed-key");
    expect(cfg.baseUrl).toBe("https://openrouter.ai/api/v1");
    expect(cfg.model).toBe(SAMPLE_MODEL);
    expect(cfg.dimensions).toBe(4096);
  });

  it("excludes embedding and its metadata from TASK_BASE_COLUMNS", () => {
    expect("embedding" in TASK_BASE_COLUMNS).toBe(false);
    expect("embeddingModel" in TASK_BASE_COLUMNS).toBe(false);
    expect("embeddingContentHash" in TASK_BASE_COLUMNS).toBe(false);
    expect("title" in TASK_BASE_COLUMNS).toBe(true);
  });
});

describe("task embedding text, hash, and write/backfill services", () => {
  it("builds deterministic composite text omitting empty fields and keeps same hash", () => {
    const text1 = buildTaskEmbeddingText({
      parentProjectName: "Extract",
      projectName: "ЭДАС",
      title: "Согласовать медиаплан",
      description: "",
      assignee: null,
    });
    const text2 = buildTaskEmbeddingText({
      parentProjectName: "Extract",
      projectName: "ЭДАС",
      title: "  Согласовать   медиаплан ",
      description: "   ",
      assignee: undefined,
    });

    expect(text1).toBe("Проект: Extract / ЭДАС\nЗадача: Согласовать медиаплан");
    expect(text1).toBe(text2);
    expect(computeTaskEmbeddingHash(text1)).toBe(computeTaskEmbeddingHash(text2));
  });

  it("detects changes only across the 4 embedding fields", () => {
    const before = {
      projectId: "p1",
      title: "Задача",
      description: "Детали",
      assignee: "Ольга",
    };
    expect(hasTaskEmbeddingInputChanged(before, { ...before })).toBe(false);
    expect(hasTaskEmbeddingInputChanged(before, { ...before, title: "Новая задача" })).toBe(true);
    expect(hasTaskEmbeddingInputChanged(before, { ...before, projectId: "p2" })).toBe(true);
  });

  it("skips embedding API call when hash and model already match", async () => {
    const source = makeSource();
    const expectedHash = computeTaskEmbeddingHash(buildTaskEmbeddingText(source));
    const embedText = vi.fn();
    const setEmbedding = vi.fn();

    const result = await ensureTaskEmbedding(source.id, {
      tasks: {
        findEmbeddingSourceById: vi.fn(async () => ({
          ...source,
          hasEmbedding: true,
          embeddingModel: SAMPLE_MODEL,
          embeddingContentHash: expectedHash,
        })),
        listActiveTasksNeedingEmbedding: vi.fn(async () => []),
        setEmbedding,
      },
      embeddings: {
        embedText,
        embedTexts: vi.fn(),
      },
      getConfig: () => SAMPLE_CONFIG,
    });

    expect(result).toEqual({ updated: false, skipped: true, failed: false });
    expect(embedText).not.toHaveBeenCalled();
    expect(setEmbedding).not.toHaveBeenCalled();
  });

  it("batch-backfills tasks with missing or outdated embeddings and degrades on failure", async () => {
    const missing = makeSource({ id: "t1", hasEmbedding: false });
    const outdated = makeSource({
      id: "t2",
      hasEmbedding: true,
      embeddingModel: "old-model",
      title: "Вторая задача",
    });
    const fakeVec = Array.from({ length: 4096 }, (_, i) => i * 0.0001);
    const embedTexts = vi.fn(async (texts: readonly string[]) => ({
      embeddings: texts.map(() => fakeVec),
      model: SAMPLE_MODEL,
      usage: { costUsd: null, promptTokens: 20, totalTokens: 20 },
    }));
    const setEmbedding = vi.fn(async () => {});

    const ok = await backfillMissingActiveTaskEmbeddings({
      tasks: {
        findEmbeddingSourceById: vi.fn(async () => null),
        listActiveTasksNeedingEmbedding: vi.fn(async () => [missing, outdated]),
        setEmbedding,
      },
      embeddings: {
        embedText: vi.fn(),
        embedTexts,
      },
      getConfig: () => SAMPLE_CONFIG,
    });

    expect(ok).toEqual({ attempted: 2, updated: 2, failed: false });
    expect(embedTexts).toHaveBeenCalledTimes(1);
    expect(setEmbedding).toHaveBeenCalledTimes(2);

    const failed = await backfillMissingActiveTaskEmbeddings({
      tasks: {
        findEmbeddingSourceById: vi.fn(async () => null),
        listActiveTasksNeedingEmbedding: vi.fn(async () => [missing]),
        setEmbedding: vi.fn(),
      },
      embeddings: {
        embedText: vi.fn(),
        embedTexts: vi.fn(async () => {
          throw new ConfigError("missing key");
        }),
      },
      getConfig: () => SAMPLE_CONFIG,
    });

    expect(failed.failed).toBe(true);
    expect(failed.updated).toBe(0);
  });
});

describe("hybrid task search and RRF", () => {
  it("uses projectId as a soft boost without filtering out tasks from other projects", () => {
    const taskOtherProject = makeSearchResult({
      id: "other-project-task",
      projectId: "proj-other",
      searchSource: "vector",
      score: 0.92,
    });
    const taskBoostedProject = makeSearchResult({
      id: "boosted-project-task",
      projectId: "proj-target",
      searchSource: "vector",
      score: 0.89,
    });

    const fused = fuseTaskSearchWithRrf({
      vectorItems: [taskOtherProject, taskBoostedProject],
      textItems: [],
      limit: 15,
      boostProjectId: "proj-target",
    });

    expect(fused.map((i) => i.id)).toEqual(["boosted-project-task", "other-project-task"]);
    expect(fused).toHaveLength(2);
  });

  it("falls back to FTS + pg_trgm in both candidates and duplicates modes when embeddings fail", async () => {
    const textHit = makeSearchResult({ id: "t-text", score: 0.72, searchSource: "text" });
    const findActiveTasksByText = vi.fn(async () => [textHit]);
    const findActiveTasksByVector = vi.fn(async () => []);

    for (const mode of ["candidates", "duplicates"] as const) {
      const result = await searchActiveTasks(
        { query: "устав", mode, projectId: "proj-1" },
        {
          tasks: { findActiveTasksByText, findActiveTasksByVector },
          embeddings: {
            embedText: vi.fn(async () => {
              throw new Error("timeout");
            }),
            embedTexts: vi.fn(),
          },
          getConfig: () => SAMPLE_CONFIG,
          backfillMissing: vi.fn(async () => ({
            attempted: 1,
            updated: 0,
            failed: true,
            error: "timeout",
          })),
        },
      );

      expect(result.usedVectorSearch).toBe(false);
      expect(result.items).toEqual([textHit]);
    }
    expect(findActiveTasksByVector).not.toHaveBeenCalled();
  });

  it("preserves calibrated [0,1] similarity score in duplicates mode", async () => {
    const vectorHit = makeSearchResult({ id: "t1", score: 0.88, searchSource: "vector" });
    const textHit = makeSearchResult({ id: "t1", score: 0.71, searchSource: "text" });

    const result = await searchActiveTasks(
      { query: "устав АНО", mode: "duplicates", projectIds: ["proj-1"] },
      {
        tasks: {
          findActiveTasksByText: vi.fn(async () => [textHit]),
          findActiveTasksByVector: vi.fn(async () => [vectorHit]),
        },
        embeddings: {
          embedText: vi.fn(async () => ({
            embedding: [0.1, 0.2],
            model: SAMPLE_MODEL,
            usage: { costUsd: null, promptTokens: 5, totalTokens: 5 },
          })),
          embedTexts: vi.fn(),
        },
        getConfig: () => SAMPLE_CONFIG,
        backfillMissing: vi.fn(async () => ({ attempted: 0, updated: 0, failed: false })),
      },
    );

    expect(result.usedVectorSearch).toBe(true);
    expect(result.items[0].score).toBe(0.88);
    expect(result.items[0].searchSource).toBe("hybrid");
  });

  it("bypasses search and embeddings in candidates mode when total active tasks <= 15", async () => {
    const activeTasks = [
      makeSearchResult({ id: "t1", title: "Задача 1" }),
      makeSearchResult({ id: "t2", title: "Задача 2" }),
    ];
    const backfillMissing = vi.fn();
    const embedText = vi.fn();
    const findActiveTasksByText = vi.fn(async () => []);
    const findActiveTasksByVector = vi.fn(async () => []);

    const fastResult = await searchActiveTasks(
      { query: "что угодно", mode: "candidates", limit: 15 },
      {
        tasks: {
          listActiveTasksForSearch: vi.fn(async () => activeTasks),
          findActiveTasksByText,
          findActiveTasksByVector,
        },
        embeddings: { embedText, embedTexts: vi.fn() },
        getConfig: () => SAMPLE_CONFIG,
        backfillMissing,
      },
    );

    expect(fastResult.usedVectorSearch).toBe(false);
    expect(fastResult.items).toEqual(activeTasks);
    expect(backfillMissing).not.toHaveBeenCalled();
    expect(embedText).not.toHaveBeenCalled();
    expect(findActiveTasksByText).not.toHaveBeenCalled();
    expect(findActiveTasksByVector).not.toHaveBeenCalled();

    // When active tasks exceed limit (16 > 15), full hybrid search runs as usual.
    const manyTasks = Array.from({ length: 16 }, (_, idx) =>
      makeSearchResult({ id: `t-${idx}`, title: `Задача ${idx}` }),
    );
    const backfillRun = vi.fn(async () => ({ attempted: 0, updated: 0, failed: false }));
    const embedRun = vi.fn(async () => ({
      embedding: [0.1, 0.2],
      model: SAMPLE_MODEL,
      usage: { costUsd: null, promptTokens: 5, totalTokens: 5 },
    }));

    const fullResult = await searchActiveTasks(
      { query: "задача", mode: "candidates", limit: 15 },
      {
        tasks: {
          listActiveTasksForSearch: vi.fn(async () => manyTasks),
          findActiveTasksByText: vi.fn(async () => [manyTasks[0]]),
          findActiveTasksByVector: vi.fn(async () => [manyTasks[0]]),
        },
        embeddings: { embedText: embedRun, embedTexts: vi.fn() },
        getConfig: () => SAMPLE_CONFIG,
        backfillMissing: backfillRun,
      },
    );

    expect(fullResult.usedVectorSearch).toBe(true);
    expect(backfillRun).toHaveBeenCalledTimes(1);
    expect(embedRun).toHaveBeenCalledTimes(1);
  });

  it("uses TASK_SEARCH_RRF_K = 50 for RRF scoring", () => {
    const fused = fuseTaskSearchWithRrf({
      vectorItems: [makeSearchResult({ id: "t1", searchSource: "vector" })],
      textItems: [],
      limit: 15,
    });
    // rank 1 => 1 / (50 + 1)
    expect(fused[0].score).toBeCloseTo(1 / 51, 8);
  });
});
