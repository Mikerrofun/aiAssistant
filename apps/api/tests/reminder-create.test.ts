import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActiveProjectForRouting } from "@/entities/project/model/types";
import type { ReminderRecord } from "@/entities/reminder/model/types";
import type { TaskSearchResult } from "@/entities/task/model/types";
import {
  routerOutputSchema,
  runCommandRun,
  validateReminderDraft,
} from "@/features/assistant/command-run";
import type {
  CommandRunDeps,
  ReminderCandidateTask,
} from "@/features/assistant/command-run/model/types";
import { AppError } from "@/shared/lib/errors";

const h = vi.hoisted(() => ({
  dbState: {
    selectQueue: [] as unknown[][],
    insertReturningQueue: [] as unknown[][],
    updateReturningQueue: [] as unknown[][],
    insertPayloads: [] as Record<string, unknown>[],
    updatePayloads: [] as Record<string, unknown>[],
  },
  ensureTaskEmbedding: vi.fn(async () => ({ updated: true, skipped: false, failed: false })),
}));

function makeFakeExecutor() {
  const nextSelect = () => h.dbState.selectQueue.shift() ?? [];
  const nextInsert = () => h.dbState.insertReturningQueue.shift() ?? [];
  const nextUpdate = () => h.dbState.updateReturningQueue.shift() ?? [];

  const selectChain = () => {
    const chain: any = {
      from: () => chain,
      leftJoin: () => chain,
      innerJoin: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: async () => nextSelect(),
      for: async () => nextSelect(),
      then: (resolve: (val: unknown) => void) => resolve(nextSelect()),
    };
    return chain;
  };

  return {
    select: () => selectChain(),
    insert: () => ({
      values: (values: Record<string, unknown>) => {
        h.dbState.insertPayloads.push(values);
        return {
          returning: async () => nextInsert(),
        };
      },
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        h.dbState.updatePayloads.push(values);
        return {
          where: () => ({
            returning: async () => nextUpdate(),
            then: (resolve: (val: unknown) => void) => resolve(undefined),
          }),
        };
      },
    }),
    transaction: async (cb: (tx: any) => Promise<unknown>) => cb(makeFakeExecutor()),
  };
}

vi.mock("@/shared/db/client", () => ({
  getDb: () => makeFakeExecutor(),
  closeDb: vi.fn(),
}));

vi.mock("@/entities/task/api/task-embeddings.service", () => ({
  ensureTaskEmbedding: h.ensureTaskEmbedding,
  backfillMissingActiveTaskEmbeddings: vi.fn(async () => ({
    attempted: 0,
    updated: 0,
    failed: false,
  })),
}));

import { pendingActionsRepository } from "@/entities/pending-action/api/pending-actions.repository";

const now = new Date("2026-12-30T09:00:00.000Z"); // 12:00 Europe/Moscow

const projects: ActiveProjectForRouting[] = [
  {
    id: "proj-1",
    parentId: null,
    slug: "extract",
    name: "Extract",
    description: null,
    profile: null,
    roleSummary: null,
    rules: null,
    priority: "P1",
    lifecycle: "PERMANENT",
  },
];

function makeCandidate(overrides?: Partial<ReminderCandidateTask>): ReminderCandidateTask {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    projectId: "proj-1",
    projectName: "Extract",
    parentProjectId: null,
    parentProjectName: null,
    title: "Согласовать медиаплан ЭДАС",
    description: null,
    assignee: null,
    dueDate: "2026-12-31",
    dueTime: "16:00",
    status: "IN_PROGRESS",
    score: 0.032,
    searchSource: "hybrid",
    existingReminder: null,
    ...overrides,
  };
}

beforeEach(() => {
  h.dbState.selectQueue = [];
  h.dbState.insertReturningQueue = [];
  h.dbState.updateReturningQueue = [];
  h.dbState.insertPayloads = [];
  h.dbState.updatePayloads = [];
  h.ensureTaskEmbedding.mockClear();
});

describe("router schema & reminder.create handler", () => {
  it("parses task.create, reminder.create, and unknown intents", () => {
    expect(
      routerOutputSchema.parse({ intent: "reminder.create", searchKeywords: "медиаплан ЭДАС" })
        .intent,
    ).toBe("reminder.create");
    expect(routerOutputSchema.parse({ intent: "task.create" }).intent).toBe("task.create");
    expect(routerOutputSchema.parse({ intent: "unknown" }).intent).toBe("unknown");
  });

  it("runs sequential retrieve -> propose for reminder.create and detects replace mode", async () => {
    const events: string[] = [];
    const existingReminder: ReminderRecord = {
      id: "rem-old-1",
      taskId: "11111111-1111-4111-8111-111111111111",
      kind: "CUSTOM",
      remindAt: new Date("2026-12-31T07:00:00.000Z"), // 10:00 MSK
      isApproximate: false,
      status: "PENDING",
      sentAt: null,
      createdAt: now,
    };
    const searchItem: TaskSearchResult = {
      id: "11111111-1111-4111-8111-111111111111",
      projectId: "proj-1",
      projectName: "Extract",
      parentProjectId: null,
      parentProjectName: null,
      title: "Согласовать медиаплан ЭДАС",
      description: null,
      assignee: null,
      dueDate: "2026-12-31",
      dueTime: "16:00",
      status: "IN_PROGRESS",
      score: 0.032,
      searchSource: "hybrid",
    };

    const callReminderCreateModel = vi.fn(async ({ messages }) => {
      events.push("propose");
      expect(messages[1].content).toContain("Согласовать медиаплан ЭДАС");
      expect(messages[1].content).toContain("текущее напоминание:");
      return {
        rawContent: JSON.stringify({
          taskId: searchItem.id,
          candidateTaskIds: [],
          clarificationQuestion: null,
          reminder: {
            kind: "custom",
            remindAt: "2026-12-31T15:00:00+03:00",
            remindTime: "15:00",
            isApproximate: false,
          },
        }),
        model: "deepseek/deepseek-v4.1-flash-1214",
        usage: { costUsd: 0.0002, promptTokens: 100, completionTokens: 50, reasoningTokens: 0 },
      };
    });

    const deps: CommandRunDeps = {
      prompts: {
        getByName: vi.fn(async (name: string) => ({ text: `prompt:${name}`, fileVersion: "1" })),
      },
      projects: { listActiveForRouting: vi.fn(async () => projects) },
      context: { listRecentInContext: vi.fn(async () => []) },
      tasks: { findSimilarActiveTasks: vi.fn(async () => []) },
      searchTasks: vi.fn(async () => {
        events.push("retrieve");
        return {
          items: [searchItem],
          usedVectorSearch: true,
          backfill: { attempted: 0, updated: 0, failed: false },
        };
      }),
      reminders: {
        listPendingByTaskIds: vi.fn(async () => new Map([[searchItem.id, [existingReminder]]])),
      },
      callRouterModel: vi.fn(async () => ({
        rawContent: JSON.stringify({
          intent: "reminder.create",
          projectId: "proj-1",
          projectCandidates: [],
          searchKeywords: "медиаплан ЭДАС",
        }),
        model: "deepseek/deepseek-v4.1-flash-1214",
        usage: { costUsd: 0.0001, promptTokens: 80, completionTokens: 30, reasoningTokens: 0 },
      })),
      callTaskCreateModel: vi.fn(),
      callReminderCreateModel,
    };

    const result = await runCommandRun(
      {
        assistantId: "assistant-1",
        contextTtlMinutes: 180,
        textAfter: "Перенеси напоминание по медиаплану ЭДАС на завтра в 15:00",
        now,
        timezone: "Europe/Moscow",
      },
      deps,
    );

    expect(events).toEqual(["retrieve", "propose"]);
    expect(result.intent).toBe("reminder.create");
    expect(result.costs.reminderCreate).toBe(0.0002);
    expect(result.proposal?.actionType).toBe("reminder.create");
    if (result.proposal?.actionType === "reminder.create") {
      expect(result.proposal.status).toBe("PENDING");
      expect(result.proposal.payload.operation).toBe("replace");
      expect(result.proposal.payload.existingReminderId).toBe("rem-old-1");
      expect(result.proposal.assistantSummary).toContain("заменено");
    }
  });

  it("defaults to -2h before dueDateTime or +2h from now when no reminder time is given", () => {
    const withDueTime = validateReminderDraft({
      draft: { taskId: "11111111-1111-4111-8111-111111111111", candidateTaskIds: [], clarificationQuestion: null, reminder: null },
      candidates: [makeCandidate({ dueDate: "2026-12-31", dueTime: "16:00" })],
      now,
      timezone: "Europe/Moscow",
    });

    expect(withDueTime.status).toBe("PENDING");
    expect(withDueTime.payload.usedDefaultTime).toBe(true);
    expect(withDueTime.payload.resolvedRemindAt).toBe("2026-12-31T11:00:00.000Z"); // 14:00 MSK
    expect(withDueTime.payload.isApproximate).toBe(false);

    const withoutDueTime = validateReminderDraft({
      draft: { taskId: "11111111-1111-4111-8111-111111111111", candidateTaskIds: [], clarificationQuestion: null, reminder: null },
      candidates: [makeCandidate({ dueDate: "2026-12-31", dueTime: null })],
      now,
      timezone: "Europe/Moscow",
    });

    expect(withoutDueTime.status).toBe("PENDING");
    expect(withoutDueTime.payload.usedDefaultTime).toBe(true);
    expect(withoutDueTime.payload.resolvedRemindAt).toBe("2026-12-30T11:00:00.000Z"); // now + 2h
    expect(withoutDueTime.payload.isApproximate).toBe(true);
  });

  it("forces NEEDS_CLARIFICATION with candidates when taskId is missing or hallucinated", () => {
    const candA = makeCandidate({ id: "task-a", title: "Задача А" });
    const candB = makeCandidate({ id: "task-b", title: "Задача Б" });

    const hallucinated = validateReminderDraft({
      draft: {
        taskId: "99999999-9999-4999-8999-999999999999",
        candidateTaskIds: ["task-a", "task-b"],
        clarificationQuestion: null,
        reminder: null,
      },
      candidates: [candA, candB],
      now,
      timezone: "Europe/Moscow",
    });

    expect(hallucinated.status).toBe("NEEDS_CLARIFICATION");
    expect(hallucinated.payload.taskId).toBeNull();
    expect(hallucinated.candidates.map((c) => c.kind === "target_task" && c.taskId)).toEqual([
      "task-a",
      "task-b",
    ]);
  });
});

describe("pendingActionsRepository.confirm for reminder.create", () => {
  it("replaces existing PENDING reminder (skipping OVERDUE_3_DAYS) without creating duplicates", async () => {
    const expiresAt = new Date(now.getTime() + 60 * 60_000);
    const oldReminder: ReminderRecord = {
      id: "rem-old",
      taskId: "task-1",
      kind: "CUSTOM",
      remindAt: new Date("2026-12-31T08:00:00.000Z"),
      isApproximate: false,
      status: "PENDING",
      sentAt: null,
      createdAt: now,
    };
    const overdueReminder: ReminderRecord = {
      id: "rem-overdue",
      taskId: "task-1",
      kind: "OVERDUE_3_DAYS",
      remindAt: new Date("2027-01-03T06:00:00.000Z"),
      isApproximate: false,
      status: "PENDING",
      sentAt: null,
      createdAt: now,
    };
    const newReminder: ReminderRecord = {
      id: "rem-new",
      taskId: "task-1",
      kind: "CUSTOM",
      remindAt: new Date("2026-12-31T12:00:00.000Z"),
      isApproximate: false,
      status: "PENDING",
      sentAt: null,
      createdAt: now,
    };

    h.dbState.selectQueue.push(
      // FOR UPDATE pending action
      [
        {
          id: "pa-1",
          assistantId: "assistant-1",
          runId: "run-1",
          actionType: "reminder.create",
          status: "PENDING",
          payload: {
            taskId: "task-1",
            taskTitle: "Медиаплан",
            reminder: {
              kind: "CUSTOM",
              remindAt: "2026-12-31T15:00:00+03:00",
              remindTime: "15:00",
              isApproximate: false,
            },
            resolvedRemindAt: "2026-12-31T12:00:00.000Z",
            isApproximate: false,
            operation: "replace",
            existingReminderId: "rem-old",
            existingRemindAt: oldReminder.remindAt.toISOString(),
            usedDefaultTime: false,
          },
          candidates: [],
          clarificationQuestion: null,
          resultEntityId: null,
          expiresAt,
          resolvedAt: null,
          createdAt: now,
          updatedAt: now,
        },
      ],
      // findActiveTaskWithProjectById
      [
        {
          task: {
            id: "task-1",
            projectId: "proj-1",
            title: "Медиаплан",
            description: null,
            owner: null,
            assignee: null,
            nextStep: null,
            dueDate: "2026-12-31",
            dueTime: "16:00",
            dateApproximate: false,
            priority: "NORMAL",
            status: "IN_PROGRESS",
            completedAt: null,
            isActive: true,
            createdAt: now,
            updatedAt: now,
          },
          projectName: "Extract",
          projectPriority: "P1",
          parentProjectId: null,
          parentProjectName: null,
          parentProjectPriority: null,
        },
      ],
      // listPendingByTaskIds before replacement
      [oldReminder, overdueReminder],
      // cancelById -> findById(rem-old)
      [oldReminder],
      // listPendingByTaskIds after replacement
      [newReminder, overdueReminder],
    );
    h.dbState.updateReturningQueue.push(
      [{ ...oldReminder, status: "CANCELLED" }],
      [
        {
          id: "pa-1",
          assistantId: "assistant-1",
          runId: "run-1",
          actionType: "reminder.create",
          status: "APPLIED",
          payload: {},
          candidates: [],
          clarificationQuestion: null,
          resultEntityId: "rem-new",
          expiresAt,
          resolvedAt: now,
          createdAt: now,
          updatedAt: now,
        },
      ],
    );
    h.dbState.insertReturningQueue.push([newReminder]);

    const res = await pendingActionsRepository.confirm("pa-1", now, "Europe/Moscow");
    expect(res.alreadyApplied).toBe(false);
    expect(res.createdReminder?.reminder.id).toBe("rem-new");
    expect(res.createdReminder?.replacedReminderId).toBe("rem-old");
    expect(h.dbState.updatePayloads[0]).toEqual({ status: "CANCELLED" });
    expect(h.ensureTaskEmbedding).not.toHaveBeenCalled();
  });

  it("rejects confirm when target task is inactive", async () => {
    const expiresAt = new Date(now.getTime() + 60 * 60_000);
    h.dbState.selectQueue.push(
      [
        {
          id: "pa-2",
          assistantId: "assistant-1",
          runId: "run-2",
          actionType: "reminder.create",
          status: "PENDING",
          payload: { taskId: "task-inactive", reminder: null, resolvedRemindAt: "2026-12-31T12:00:00.000Z" },
          candidates: [],
          clarificationQuestion: null,
          resultEntityId: null,
          expiresAt,
          resolvedAt: null,
          createdAt: now,
          updatedAt: now,
        },
      ],
      [],
    );

    await expect(pendingActionsRepository.confirm("pa-2", now, "Europe/Moscow")).rejects.toThrow(
      AppError,
    );
  });

  it("is idempotent on replay when already APPLIED", async () => {
    const existingReminder: ReminderRecord = {
      id: "rem-new",
      taskId: "task-1",
      kind: "CUSTOM",
      remindAt: new Date("2026-12-31T12:00:00.000Z"),
      isApproximate: false,
      status: "PENDING",
      sentAt: null,
      createdAt: now,
    };
    h.dbState.selectQueue.push(
      [
        {
          id: "pa-1",
          assistantId: "assistant-1",
          runId: "run-1",
          actionType: "reminder.create",
          status: "APPLIED",
          payload: { taskTitle: "Медиаплан", existingReminderId: "rem-old" },
          candidates: [],
          clarificationQuestion: null,
          resultEntityId: "rem-new",
          expiresAt: now,
          resolvedAt: now,
          createdAt: now,
          updatedAt: now,
        },
      ],
      [existingReminder],
      [{ id: "task-1", projectId: "proj-1", title: "Медиаплан", description: null, owner: null, assignee: null, nextStep: null, dueDate: "2026-12-31", dueTime: "16:00", dateApproximate: false, priority: "NORMAL", status: "IN_PROGRESS", completedAt: null, isActive: true, createdAt: now, updatedAt: now }],
      [existingReminder],
    );

    const res = await pendingActionsRepository.confirm("pa-1", now, "Europe/Moscow");
    expect(res.alreadyApplied).toBe(true);
    expect(res.createdReminder?.reminder.id).toBe("rem-new");
    expect(h.dbState.insertPayloads).toHaveLength(0);
    expect(h.dbState.updatePayloads).toHaveLength(0);
  });
});
