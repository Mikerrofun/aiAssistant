import Fastify from "fastify";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  dbState: {
    selectQueue: [] as unknown[][],
    insertReturningQueue: [] as unknown[][],
    updateReturningQueue: [] as unknown[][],
    executeQueue: [] as { rows: unknown[] }[],
    insertPayloads: [] as Record<string, unknown>[],
    updatePayloads: [] as Record<string, unknown>[],
  },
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
      groupBy: () => chain,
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
    execute: async () => h.dbState.executeQueue.shift() ?? { rows: [] },
    transaction: async (cb: (tx: any) => Promise<unknown>) => cb(makeFakeExecutor()),
  };
}

vi.mock("@/shared/db/client", () => ({
  getDb: () => makeFakeExecutor(),
  closeDb: vi.fn(),
}));

import { registerRemindersRoutes } from "@/app/routes/reminders.routes";
import { registerUserSettingsRoutes } from "@/app/routes/user-settings.routes";
import { pendingActionsRepository } from "@/entities/pending-action/api/pending-actions.repository";
import { remindersRepository } from "@/entities/reminder/api/reminders.repository";
import { computeRemindAt } from "@/entities/reminder/lib/compute-remind-at";
import {
  revalidateManualTaskDraft,
  validateTaskDraft,
} from "@/features/assistant/command-run/handlers/task-create/validate-draft";
import { taskCreateLlmOutputSchema } from "@/features/assistant/command-run/model/schemas";
import { buildWorkspaceEtag, getWorkspaceMeta } from "@/shared/db/workspace-meta";
import { AppError } from "@/shared/lib/errors";

beforeEach(() => {
  h.dbState.selectQueue = [];
  h.dbState.insertReturningQueue = [];
  h.dbState.updateReturningQueue = [];
  h.dbState.executeQueue = [];
  h.dbState.insertPayloads = [];
  h.dbState.updatePayloads = [];
});

describe("workspace meta etag", () => {
  it("changes etag when tasks or projects metadata changes", async () => {
    const base = buildWorkspaceEtag({
      tasksMaxUpdatedAt: "2026-12-30T10:00:00.000Z",
      activeTasksCount: 3,
      projectsMaxUpdatedAt: "2026-12-30T09:00:00.000Z",
      projectsCount: 7,
    });
    expect(
      buildWorkspaceEtag({
        tasksMaxUpdatedAt: "2026-12-30T10:05:00.000Z",
        activeTasksCount: 3,
        projectsMaxUpdatedAt: "2026-12-30T09:00:00.000Z",
        projectsCount: 7,
      }),
    ).not.toBe(base);
    expect(
      buildWorkspaceEtag({
        tasksMaxUpdatedAt: "2026-12-30T10:00:00.000Z",
        activeTasksCount: 2,
        projectsMaxUpdatedAt: "2026-12-30T09:00:00.000Z",
        projectsCount: 7,
      }),
    ).not.toBe(base);
    expect(
      buildWorkspaceEtag({
        tasksMaxUpdatedAt: "2026-12-30T10:00:00.000Z",
        activeTasksCount: 3,
        projectsMaxUpdatedAt: "2026-12-30T11:00:00.000Z",
        projectsCount: 7,
      }),
    ).not.toBe(base);
    expect(
      buildWorkspaceEtag({
        tasksMaxUpdatedAt: "2026-12-30T10:00:00.000Z",
        activeTasksCount: 3,
        projectsMaxUpdatedAt: "2026-12-30T09:00:00.000Z",
        projectsCount: 8,
      }),
    ).not.toBe(base);

    h.dbState.executeQueue.push({
      rows: [
        {
          tasks_max_updated_at: "2026-12-30T10:00:00.000Z",
          active_tasks_count: 3,
          projects_max_updated_at: "2026-12-30T09:00:00.000Z",
          projects_count: 7,
        },
      ],
    });
    const meta = await getWorkspaceMeta();
    expect(meta.etag).toBe(base);
  });
});

describe("computeRemindAt", () => {
  // 2026-12-30 12:00:00 Europe/Moscow (UTC+3)
  const now = new Date("2026-12-30T09:00:00.000Z");

  it("uses 09:00 Europe/Moscow and isApproximate=true for DAY_BEFORE and ON_DUE_DATE without explicit time", () => {
    const dayBefore = computeRemindAt({
      draft: { kind: "DAY_BEFORE" },
      dueDate: "2027-01-02",
      dueTime: null,
      now,
      timezone: "Europe/Moscow",
    });
    // 2027-01-01 09:00 MSK = 06:00 UTC
    expect(dayBefore).toEqual({
      kind: "DAY_BEFORE",
      remindAt: new Date("2027-01-01T06:00:00.000Z"),
      isApproximate: true,
    });

    const onDue = computeRemindAt({
      draft: { kind: "ON_DUE_DATE" },
      dueDate: "2027-01-02",
      dueTime: null,
      now,
      timezone: "Europe/Moscow",
    });
    expect(onDue).toEqual({
      kind: "ON_DUE_DATE",
      remindAt: new Date("2027-01-02T06:00:00.000Z"),
      isApproximate: true,
    });
  });

  it("falls back to 2 hours before dueTime when dueDate is today and DAY_BEFORE is chosen", () => {
    const ok = computeRemindAt({
      draft: { kind: "DAY_BEFORE" },
      dueDate: "2026-12-30",
      dueTime: "16:00",
      now,
      timezone: "Europe/Moscow",
    });
    // 16:00 MSK - 2h = 14:00 MSK = 11:00 UTC
    expect(ok).toEqual({
      kind: "DAY_BEFORE",
      remindAt: new Date("2026-12-30T11:00:00.000Z"),
      isApproximate: false,
    });

    // Without dueTime -> null
    expect(
      computeRemindAt({
        draft: { kind: "DAY_BEFORE" },
        dueDate: "2026-12-30",
        dueTime: null,
        now,
        timezone: "Europe/Moscow",
      }),
    ).toBeNull();

    // dueTime 13:30 MSK - 2h = 11:30 MSK <= 12:00 MSK (now) -> null
    expect(
      computeRemindAt({
        draft: { kind: "DAY_BEFORE" },
        dueDate: "2026-12-30",
        dueTime: "13:30",
        now,
        timezone: "Europe/Moscow",
      }),
    ).toBeNull();
  });

  it("preserves explicit CUSTOM remindAt in future and rejects past or NONE/null", () => {
    const future = computeRemindAt({
      draft: { kind: "CUSTOM", remindAt: "2026-12-30T14:00:00+03:00" },
      dueDate: "2027-01-05",
      dueTime: null,
      now,
      timezone: "Europe/Moscow",
    });
    expect(future).toEqual({
      kind: "CUSTOM",
      remindAt: new Date("2026-12-30T11:00:00.000Z"),
      isApproximate: false,
    });

    expect(
      computeRemindAt({
        draft: { kind: "CUSTOM", remindAt: "2026-12-30T11:59:00+03:00" },
        dueDate: "2027-01-05",
        dueTime: null,
        now,
        timezone: "Europe/Moscow",
      }),
    ).toBeNull();

    expect(
      computeRemindAt({
        draft: { kind: "NONE" },
        dueDate: "2027-01-05",
        dueTime: "10:00",
        now,
        timezone: "Europe/Moscow",
      }),
    ).toBeNull();

    expect(
      computeRemindAt({
        draft: null,
        dueDate: "2027-01-05",
        dueTime: "10:00",
        now,
        timezone: "Europe/Moscow",
      }),
    ).toBeNull();
  });
});

describe("taskCreateLlmOutputSchema reminder parsing", () => {
  it("normalizes lowercase kind and treats none/null as null", () => {
    const parsed = taskCreateLlmOutputSchema.parse({
      title: "Позвонить врачу",
      dueDate: "2027-01-05",
      reminder: { kind: "custom", remindAt: "2027-01-05T10:00:00+03:00", isApproximate: false },
    });
    expect(parsed.reminder).toEqual({
      kind: "CUSTOM",
      remindAt: "2027-01-05T10:00:00+03:00",
      remindTime: null,
      isApproximate: false,
    });

    const none = taskCreateLlmOutputSchema.parse({
      title: "Задача без напоминания",
      reminder: { kind: "none" },
    });
    expect(none.reminder).toBeNull();
  });

  it("derives dueDate and remindTime from CUSTOM remindAt when dueDate is omitted (R02)", () => {
    const proposal = validateTaskDraft({
      draft: {
        title: "Оплатить счёт подрядчику",
        description: null,
        dueDate: null,
        dueTime: null,
        dateApproximate: false,
        priority: "NORMAL",
        reminder: {
          kind: "CUSTOM",
          remindAt: "2026-12-30T14:00:00+03:00",
          remindTime: null,
          isApproximate: false,
        },
        clarificationQuestion: null,
      },
      router: {
        intent: "task.create",
        projectId: "proj-1",
        projectCandidates: [],
        searchKeywords: "",
      },
      projects: [
        {
          id: "proj-1",
          parentId: null,
          slug: "repair",
          name: "Ремонт",
          description: null,
          profile: null,
          roleSummary: null,
          rules: null,
          priority: "P1",
          lifecycle: "TEMPORARY",
        },
      ],
      similarTasks: [],
      now: new Date("2026-12-30T09:00:00.000Z"),
      timezone: "Europe/Moscow",
    });

    expect(proposal.status).toBe("PENDING");
    expect(proposal.payload.dueDate).toBe("2026-12-30");
    expect(proposal.payload.reminder?.remindTime).toBe("14:00");
  });

  it("preserves DAY_BEFORE reminder across manual draft patch when user fills missing dueDate", () => {
    const result = revalidateManualTaskDraft({
      currentPayload: {
        title: "Отправить договор",
        description: null,
        projectId: "proj-1",
        projectName: "ДвиЗЗ",
        parentProjectId: null,
        parentProjectName: null,
        owner: null,
        assignee: null,
        nextStep: null,
        dueDate: null,
        dueTime: null,
        dateApproximate: false,
        priority: "NORMAL",
        reminder: { kind: "DAY_BEFORE", remindAt: null, remindTime: null, isApproximate: false },
        missingFields: ["dueDate"],
        warnings: [],
      },
      patch: { dueDate: "2027-01-05" },
      projects: [
        {
          id: "proj-1",
          parentId: null,
          slug: "dvizz",
          name: "ДвиЗЗ",
          description: null,
          profile: null,
          roleSummary: null,
          rules: null,
          priority: "P1",
          lifecycle: "PERMANENT",
        },
      ],
      currentCandidates: [],
      timezone: "Europe/Moscow",
    });

    expect(result.status).toBe("PENDING");
    expect(result.payload.dueDate).toBe("2027-01-05");
    expect(result.payload.reminder).toMatchObject({ kind: "DAY_BEFORE" });
  });
});

describe("pendingActionsRepository.confirm with reminders", () => {
  const now = new Date("2026-12-30T09:00:00.000Z"); // 12:00 MSK
  const future = new Date("2026-12-31T00:00:00.000Z");

  function makePendingRow(payload: Record<string, unknown>) {
    return {
      id: "pa-rem",
      assistantId: "a-1",
      runId: "r-1",
      actionType: "task.create",
      payload,
      status: "PENDING",
      candidates: [],
      clarificationQuestion: null,
      resultEntityId: null,
      expiresAt: future,
      resolvedAt: null,
      createdAt: now,
      updatedAt: now,
    };
  }

  it("creates task + reminder in one transaction when payload.reminder is set", async () => {
    h.dbState.selectQueue.push(
      [
        makePendingRow({
          title: "Купить плитку",
          projectId: "proj-1",
          dueDate: "2027-01-02",
          dueTime: null,
          reminder: { kind: "DAY_BEFORE" },
        }),
      ],
      [{ id: "proj-1", parentId: null, isActive: true, archivedAt: null }],
    );
    h.dbState.insertReturningQueue.push(
      [
        {
          id: "task-1",
          projectId: "proj-1",
          title: "Купить плитку",
          description: null,
          owner: null,
          assignee: null,
          nextStep: null,
          dueDate: "2027-01-02",
          dueTime: null,
          dateApproximate: false,
          priority: "NORMAL",
          status: "IN_PROGRESS",
          completedAt: null,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
      ],
      [
        {
          id: "rem-1",
          taskId: "task-1",
          kind: "DAY_BEFORE",
          remindAt: new Date("2027-01-01T06:00:00.000Z"),
          isApproximate: true,
          status: "PENDING",
          sentAt: null,
          createdAt: now,
        },
      ],
    );
    h.dbState.updateReturningQueue.push([
      { ...makePendingRow({}), status: "APPLIED", resultEntityId: "task-1", resolvedAt: now },
    ]);

    const res = await pendingActionsRepository.confirm("pa-rem", now, "Europe/Moscow");
    expect(h.dbState.insertPayloads).toHaveLength(2);
    expect(h.dbState.insertPayloads[1]).toMatchObject({
      taskId: "task-1",
      kind: "DAY_BEFORE",
      isApproximate: true,
      status: "PENDING",
    });
    expect(res.createdEntity?.reminders).toHaveLength(1);
    expect(res.createdEntity?.reminders[0].id).toBe("rem-1");
  });

  it("does not insert a reminder when payload.reminder is null or missing (legacy payload)", async () => {
    for (const payload of [
      { title: "Задача 1", projectId: "proj-1", dueDate: "2027-01-02", reminder: null },
      { title: "Задача 2", projectId: "proj-1", dueDate: "2027-01-02" },
    ]) {
      h.dbState.insertPayloads = [];
      h.dbState.selectQueue.push(
        [makePendingRow(payload)],
        [{ id: "proj-1", parentId: null, isActive: true, archivedAt: null }],
      );
      h.dbState.insertReturningQueue.push([
        {
          id: "task-1",
          projectId: "proj-1",
          title: payload.title,
          description: null,
          owner: null,
          assignee: null,
          nextStep: null,
          dueDate: "2027-01-02",
          dueTime: null,
          dateApproximate: false,
          priority: "NORMAL",
          status: "IN_PROGRESS",
          completedAt: null,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
      ]);
      h.dbState.updateReturningQueue.push([
        { ...makePendingRow(payload), status: "APPLIED", resultEntityId: "task-1" },
      ]);

      const res = await pendingActionsRepository.confirm("pa-rem", now, "Europe/Moscow");
      expect(h.dbState.insertPayloads).toHaveLength(1);
      expect(res.createdEntity?.reminders).toEqual([]);
    }
  });
});

describe("remindersRepository lifecycle", () => {
  const now = new Date("2026-12-30T09:00:00.000Z");

  it("cancels pending reminders when task is closed", async () => {
    h.dbState.updateReturningQueue.push([{ id: "rem-1" }, { id: "rem-2" }]);
    const cancelled = await remindersRepository.cancelPendingByTaskId(makeFakeExecutor() as any, "task-1");
    expect(cancelled).toBe(2);
    expect(h.dbState.updatePayloads[0]).toMatchObject({ status: "CANCELLED" });
  });

  it("recalculates only DAY_BEFORE and ON_DUE_DATE without touching CUSTOM", async () => {
    h.dbState.selectQueue.push([
      {
        id: "rem-auto",
        taskId: "task-1",
        kind: "DAY_BEFORE",
        remindAt: new Date("2027-01-01T06:00:00.000Z"),
        isApproximate: true,
        status: "PENDING",
        sentAt: null,
        createdAt: now,
      },
    ]);
    h.dbState.insertReturningQueue.push([
      {
        id: "rem-auto-2",
        taskId: "task-1",
        kind: "DAY_BEFORE",
        remindAt: new Date("2027-01-04T06:00:00.000Z"),
        isApproximate: true,
        status: "PENDING",
        sentAt: null,
        createdAt: now,
      },
    ]);

    const recreated = await remindersRepository.syncAutoRemindersForTask(makeFakeExecutor() as any, {
      taskId: "task-1",
      dueDate: "2027-01-05",
      dueTime: null,
      now,
      timezone: "Europe/Moscow",
    });

    expect(h.dbState.updatePayloads[0]).toMatchObject({ status: "CANCELLED" });
    expect(recreated).toHaveLength(1);
    expect(recreated[0].remindAt).toEqual(new Date("2027-01-04T06:00:00.000Z"));
  });
});

describe("HTTP routes /api/user/settings and /api/reminders", () => {
  function createTestApp() {
    const app = Fastify();
    app.setErrorHandler((error, _req, reply) => {
      if (error instanceof AppError) {
        return reply.status(error.statusCode).send({
          error: { code: error.code, message: error.message },
        });
      }
      return reply.status(500).send({ error: { code: "internal", message: "err" } });
    });
    registerUserSettingsRoutes(app);
    registerRemindersRoutes(app);
    return app;
  }

  it("GET and PATCH /api/user/settings persist values and reject invalid time", async () => {
    const app = createTestApp();

    // GET /api/user/settings
    h.dbState.selectQueue.push(
      [{ id: "user-1" }],
      [
        {
          id: "us-1",
          userId: "user-1",
          timezone: "Europe/Moscow",
          dailySummaryTime: "08:00:00",
          dailySummaryEnabled: true,
          notificationsEnabled: true,
        },
      ],
    );
    const getRes = await app.inject({ method: "GET", url: "/api/user/settings" });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json()).toEqual({
      dailySummaryEnabled: true,
      dailySummaryTime: "08:00",
      timezone: "Europe/Moscow",
      notificationsEnabled: true,
    });

    // Invalid time rejected with 400
    const badRes = await app.inject({
      method: "PATCH",
      url: "/api/user/settings",
      payload: { dailySummaryTime: "25:99" },
    });
    expect(badRes.statusCode).toBe(400);

    // Valid PATCH
    h.dbState.selectQueue.push(
      [{ id: "user-1" }],
      [
        {
          id: "us-1",
          userId: "user-1",
          timezone: "Europe/Moscow",
          dailySummaryTime: "08:00:00",
          dailySummaryEnabled: true,
          notificationsEnabled: true,
        },
      ],
    );
    h.dbState.updateReturningQueue.push([
      {
        id: "us-1",
        userId: "user-1",
        timezone: "Europe/Moscow",
        dailySummaryTime: "09:15:00",
        dailySummaryEnabled: false,
        notificationsEnabled: true,
      },
    ]);
    const patchRes = await app.inject({
      method: "PATCH",
      url: "/api/user/settings",
      payload: { dailySummaryEnabled: false, dailySummaryTime: "09:15" },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json()).toEqual({
      dailySummaryEnabled: false,
      dailySummaryTime: "09:15",
      timezone: "Europe/Moscow",
      notificationsEnabled: true,
    });
  });

  it("GET /api/reminders serializes reminder list with task metadata", async () => {
    const app = createTestApp();
    h.dbState.selectQueue.push([
      {
        reminder: {
          id: "rem-1",
          taskId: "task-1",
          kind: "CUSTOM",
          remindAt: new Date("2027-01-01T10:00:00.000Z"),
          isApproximate: false,
          status: "PENDING",
          sentAt: null,
          createdAt: new Date("2026-12-30T10:00:00.000Z"),
        },
        taskTitle: "Позвонить клиенту",
        taskDueDate: "2027-01-01",
        taskDueTime: "14:00:00",
        taskStatus: "IN_PROGRESS",
        projectId: "sub-1",
        projectName: "ЭДАС",
        parentProjectId: "root-1",
        parentProjectName: "Extract",
      },
    ]);
    const res = await app.inject({ method: "GET", url: "/api/reminders?status=PENDING" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.reminders).toHaveLength(1);
    expect(body.reminders[0]).toMatchObject({
      id: "rem-1",
      taskId: "task-1",
      taskTitle: "Позвонить клиенту",
      projectName: "ЭДАС",
      parentProjectName: "Extract",
    });
  });
});
