import { afterEach, describe, expect, it, vi } from "vitest";
import { backfillMissingActiveTaskEmbeddings } from "@/entities/task/api/task-embeddings.service";
import { searchActiveTasks } from "@/entities/task/api/task-search.service";
import { TASK_BASE_COLUMNS } from "@/entities/task/api/tasks.repository";
import { fuseTaskSearchWithRrf } from "@/entities/task/lib/rrf";
import {
  buildTaskEmbeddingText,
  hasTaskEmbeddingInputChanged,
} from "@/entities/task/lib/task-embedding-text";
import { TASK_SEARCH_DUPLICATES_MIN_VECTOR_SIMILARITY } from "@/entities/task/model/config";
import type { TaskEmbeddingSourceRecord, TaskSearchResult } from "@/entities/task/model/types";
import { EMBEDDING_BATCH_SIZE } from "@/integrations/embeddings/config";
import { embedTexts } from "@/integrations/embeddings/openrouter-embeddings";
import { getEmbeddingConfig, TASK_EMBEDDING_DIMENSIONS } from "@/shared/lib/env";
import {
  type PersistedErrorEntry,
  runWithErrorContext,
  setErrorLogSink,
} from "@/shared/lib/error-logger";
import { ConfigError } from "@/shared/lib/errors";

const SAMPLE_MODEL = "qwen/qwen3-embedding-8b";
const SAMPLE_CONFIG = {
  baseUrl: "https://openrouter.ai/api/v1",
  apiKey: "test-embed-key",
  model: SAMPLE_MODEL,
  dimensions: TASK_EMBEDDING_DIMENSIONS,
  timeoutMs: 5000,
  retryAttempts: 5,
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
  const originalRetryAttempts = process.env.EMBEDDING_RETRY_ATTEMPTS;
  const originalTimeoutMs = process.env.EMBEDDING_TIMEOUT_MS;

  afterEach(() => {
    setErrorLogSink(null);
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (originalEmbedKey === undefined) delete process.env.OPENROUTER_EMBEDING_KEY;
    else process.env.OPENROUTER_EMBEDING_KEY = originalEmbedKey;
    if (originalApiKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = originalApiKey;
    if (originalBaseUrl === undefined) delete process.env.OPENROUTER_BASE_URL;
    else process.env.OPENROUTER_BASE_URL = originalBaseUrl;
    if (originalRetryAttempts === undefined) delete process.env.EMBEDDING_RETRY_ATTEMPTS;
    else process.env.EMBEDDING_RETRY_ATTEMPTS = originalRetryAttempts;
    if (originalTimeoutMs === undefined) delete process.env.EMBEDDING_TIMEOUT_MS;
    else process.env.EMBEDDING_TIMEOUT_MS = originalTimeoutMs;
  });

  it("reads OPENROUTER_EMBEDING_KEY, uses 4096 dims, 5 retry attempts, and 5s timeout by default", () => {
    process.env.OPENROUTER_API_KEY = "llm-only-key";
    delete process.env.OPENROUTER_EMBEDING_KEY;
    delete process.env.EMBEDDING_RETRY_ATTEMPTS;
    delete process.env.EMBEDDING_TIMEOUT_MS;
    expect(() => getEmbeddingConfig()).toThrow(ConfigError);

    process.env.OPENROUTER_EMBEDING_KEY = "dedicated-embed-key";
    delete process.env.OPENROUTER_BASE_URL;
    const cfg = getEmbeddingConfig();
    expect(cfg.apiKey).toBe("dedicated-embed-key");
    expect(cfg.baseUrl).toBe("https://openrouter.ai/api/v1");
    expect(cfg.model).toBe(SAMPLE_MODEL);
    expect(cfg.dimensions).toBe(4096);
    expect(cfg.retryAttempts).toBe(5);
    expect(cfg.timeoutMs).toBe(5000);
  });

  it("excludes embedding and its metadata from TASK_BASE_COLUMNS", () => {
    expect("embedding" in TASK_BASE_COLUMNS).toBe(false);
    expect("embeddingModel" in TASK_BASE_COLUMNS).toBe(false);
    expect("title" in TASK_BASE_COLUMNS).toBe(true);
  });

  it("retries invalid_embedding_response up to 5 attempts with 1.5s backoff and logs retry warnings", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const logged: PersistedErrorEntry[] = [];
    setErrorLogSink((entry) => {
      logged.push(entry);
    });

    const validVector = Array.from({ length: 4096 }, (_, i) => i * 0.0001);
    let calls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      calls++;
      if (calls < 5) {
        return new Response(
          JSON.stringify({
            model: SAMPLE_MODEL,
            data: [{ index: 0, embedding: [0.1, 0.2] }], // wrong dimensions -> invalid_embedding_response
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          model: SAMPLE_MODEL,
          data: [{ index: 0, embedding: validVector }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const runId = "11111111-1111-4111-8111-111111111111";
    const promise = runWithErrorContext({ runId }, () => embedTexts(["устав АНО"], SAMPLE_CONFIG));
    await vi.advanceTimersByTimeAsync(1500 * 4);
    const result = await promise;

    expect(calls).toBe(5);
    expect(result.embeddings).toHaveLength(1);
    expect(result.embeddings[0]).toHaveLength(4096);
    expect(logged).toHaveLength(4);
    expect(logged.every((entry) => entry.code === "invalid_embedding_response")).toBe(true);
    expect(logged.every((entry) => entry.source === "embeddings")).toBe(true);
    expect(logged.every((entry) => entry.runId === runId)).toBe(true);
  });
});

describe("task embedding text and lazy backfill service", () => {
  afterEach(() => {
    setErrorLogSink(null);
    vi.restoreAllMocks();
  });

  it("builds deterministic composite text omitting empty fields", () => {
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

  it("batch-backfills missing embeddings, isolates failed batches, and records errors", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const logged: PersistedErrorEntry[] = [];
    setErrorLogSink((entry) => {
      logged.push(entry);
    });

    // 65 tasks -> 2 batches (64 + 1). Fail batch 1, succeed batch 2.
    const candidates = Array.from({ length: EMBEDDING_BATCH_SIZE + 1 }, (_, i) =>
      makeSource({ id: `task-${i}`, title: `Задача ${i}` }),
    );
    const fakeVec = Array.from({ length: 4096 }, (_, i) => i * 0.0001);
    let batchCalls = 0;
    const embedTextsMock = vi.fn(async (texts: readonly string[]) => {
      batchCalls++;
      if (batchCalls === 1) {
        throw new Error("provider overloaded");
      }
      return {
        embeddings: texts.map(() => fakeVec),
        model: SAMPLE_MODEL,
        usage: { costUsd: null, promptTokens: 20, totalTokens: 20 },
      };
    });
    const setEmbedding = vi.fn(async () => {});

    const result = await backfillMissingActiveTaskEmbeddings({
      tasks: {
        listActiveTasksNeedingEmbedding: vi.fn(async () => candidates),
        setEmbedding,
      },
      embeddings: {
        embedText: vi.fn(),
        embedTexts: embedTextsMock,
      },
      getConfig: () => SAMPLE_CONFIG,
    });

    expect(embedTextsMock).toHaveBeenCalledTimes(2);
    expect(setEmbedding).toHaveBeenCalledTimes(1);
    expect(result.attempted).toBe(EMBEDDING_BATCH_SIZE + 1);
    expect(result.updated).toBe(1);
    expect(result.failed).toBe(true);
    expect(result.failedTaskIds).toHaveLength(EMBEDDING_BATCH_SIZE);
    expect(result.failedTaskIds?.[0]).toBe("task-0");
    await Promise.resolve();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      source: "embeddings",
      stage: "embeddings.backfill",
      severity: "error",
    });
  });
});

describe("hybrid task search, simplified duplicates, and RRF", () => {
  afterEach(() => {
    setErrorLogSink(null);
    vi.restoreAllMocks();
  });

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

  it("keeps vector search running in candidates mode even when a backfill batch fails, and falls back to text if query embedding fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const textHit = makeSearchResult({ id: "t-unembedded", score: 0.72, searchSource: "text" });
    const vectorHit = makeSearchResult({ id: "t-embedded", score: 0.89, searchSource: "vector" });

    // Partial backfill failure: existing embedded tasks still run vector search, unembedded found via text.
    const partialResult = await searchActiveTasks(
      { query: "устав", mode: "candidates", projectId: "proj-1" },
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
        backfillMissing: vi.fn(async () => ({
          attempted: 1,
          updated: 0,
          failed: true,
          failedTaskIds: ["t-unembedded"],
          error: "batch failed",
        })),
      },
    );

    expect(partialResult.usedVectorSearch).toBe(true);
    expect(partialResult.items.map((item) => item.id)).toEqual(["t-embedded", "t-unembedded"]);

    // Query embedding failure in candidates mode: falls back cleanly to FTS + pg_trgm.
    const logged: PersistedErrorEntry[] = [];
    setErrorLogSink((entry) => {
      logged.push(entry);
    });
    const fallbackResult = await searchActiveTasks(
      { query: "устав", mode: "candidates", projectId: "proj-1" },
      {
        tasks: {
          findActiveTasksByText: vi.fn(async () => [textHit]),
          findActiveTasksByVector: vi.fn(async () => []),
        },
        embeddings: {
          embedText: vi.fn(async () => {
            throw new Error("timeout");
          }),
          embedTexts: vi.fn(),
        },
        getConfig: () => SAMPLE_CONFIG,
        backfillMissing: vi.fn(async () => ({ attempted: 0, updated: 0, failed: false })),
      },
    );

    expect(fallbackResult.usedVectorSearch).toBe(false);
    expect(fallbackResult.items).toEqual([textHit]);
    await Promise.resolve();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      source: "task_search",
      stage: "task_search.candidates",
      severity: "error",
    });
  });

  it("uses vector-only search with 0.8 threshold in duplicates mode and returns empty on embedding error", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const vectorHit = makeSearchResult({ id: "t1", score: 0.88, searchSource: "vector" });
    const findActiveTasksByText = vi.fn(async () => [
      makeSearchResult({ id: "t-text", score: 0.9, searchSource: "text" }),
    ]);
    const findActiveTasksByVector = vi.fn(async () => [vectorHit]);

    const result = await searchActiveTasks(
      { query: "устав АНО", mode: "duplicates", projectIds: ["proj-1"] },
      {
        tasks: {
          findActiveTasksByText,
          findActiveTasksByVector,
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
    expect(result.items).toEqual([vectorHit]);
    expect(findActiveTasksByText).not.toHaveBeenCalled();
    expect(findActiveTasksByVector).toHaveBeenCalledWith({
      embedding: [0.1, 0.2],
      projectIds: ["proj-1"],
      limit: 3,
      minSimilarity: TASK_SEARCH_DUPLICATES_MIN_VECTOR_SIMILARITY,
    });
    expect(TASK_SEARCH_DUPLICATES_MIN_VECTOR_SIMILARITY).toBe(0.8);

    const failedResult = await searchActiveTasks(
      { query: "устав АНО", mode: "duplicates", projectIds: ["proj-1"] },
      {
        tasks: {
          findActiveTasksByText,
          findActiveTasksByVector: vi.fn(async () => []),
        },
        embeddings: {
          embedText: vi.fn(async () => {
            throw new Error("timeout");
          }),
          embedTexts: vi.fn(),
        },
        getConfig: () => SAMPLE_CONFIG,
        backfillMissing: vi.fn(async () => ({ attempted: 0, updated: 0, failed: false })),
      },
    );

    expect(failedResult.usedVectorSearch).toBe(false);
    expect(failedResult.items).toEqual([]);
    expect(findActiveTasksByText).not.toHaveBeenCalled();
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
