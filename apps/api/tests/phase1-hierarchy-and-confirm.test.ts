import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/shared/lib/errors";

const h = vi.hoisted(() => ({
  dbState: {
    selectQueue: [] as unknown[][],
    insertReturningQueue: [] as unknown[][],
    updateReturningQueue: [] as unknown[][],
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

import { projectsRepository } from "@/entities/project/api/projects.repository";
import { projectNotesRepository } from "@/entities/project-note/api/project-notes.repository";
import { pendingActionsRepository } from "@/entities/pending-action/api/pending-actions.repository";

beforeEach(() => {
  h.dbState.selectQueue = [];
  h.dbState.insertReturningQueue = [];
  h.dbState.updateReturningQueue = [];
  h.dbState.insertPayloads = [];
  h.dbState.updatePayloads = [];
});

describe("projectsRepository depth & archive invariants", () => {
  it("allows creating a subproject under an active root project", async () => {
    const now = new Date();
    h.dbState.selectQueue.push([
      {
        id: "root-1",
        parentId: null,
        isActive: true,
        archivedAt: null,
      },
    ]);
    h.dbState.insertReturningQueue.push([
      {
        id: "sub-1",
        parentId: "root-1",
        slug: null,
        name: "ЭДАС",
        description: null,
        profile: null,
        roleSummary: null,
        rules: null,
        priority: "P1",
        lifecycle: "TEMPORARY",
        userId: null,
        isActive: true,
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const created = await projectsRepository.create({
      parentId: "root-1",
      name: "ЭДАС",
      priority: "P1",
      lifecycle: "TEMPORARY",
    });

    expect(created.parentId).toBe("root-1");
    expect(h.dbState.insertPayloads[0]).toMatchObject({
      parentId: "root-1",
      name: "ЭДАС",
      priority: "P1",
      lifecycle: "TEMPORARY",
    });
  });

  it("rejects creating a 3rd-level subproject when parent already has parentId", async () => {
    h.dbState.selectQueue.push([
      {
        id: "sub-1",
        parentId: "root-1",
        isActive: true,
        archivedAt: null,
      },
    ]);

    await expect(
      projectsRepository.create({
        parentId: "sub-1",
        name: "Уровень 3",
      }),
    ).rejects.toMatchObject({
      code: "invalid_parent_project",
      statusCode: 400,
    });
    expect(h.dbState.insertPayloads).toHaveLength(0);
  });

  it("rejects creating a subproject under an archived root project", async () => {
    h.dbState.selectQueue.push([
      {
        id: "root-archived",
        parentId: null,
        isActive: false,
        archivedAt: new Date(),
      },
    ]);

    await expect(
      projectsRepository.create({
        parentId: "root-archived",
        name: "Новый подпроект",
      }),
    ).rejects.toMatchObject({
      code: "invalid_parent_project",
      statusCode: 400,
    });
  });
});

describe("projectNotesRepository agreement lifecycle & supersede", () => {
  it("forces agreementStatus=TENTATIVE by default for AGREEMENT and null for NOTE", async () => {
    const fakeTx = makeFakeExecutor() as any;
    h.dbState.insertReturningQueue.push([{ id: "n1", type: "AGREEMENT", agreementStatus: "TENTATIVE" }]);
    await projectNotesRepository.create(fakeTx, {
      projectId: "proj-1",
      type: "AGREEMENT",
      title: "Предварительные условия",
      content: "Обсудили процент от привлечения",
    });
    expect(h.dbState.insertPayloads[0]).toMatchObject({
      type: "AGREEMENT",
      agreementStatus: "TENTATIVE",
    });

    h.dbState.insertReturningQueue.push([{ id: "n2", type: "NOTE", agreementStatus: null }]);
    await projectNotesRepository.create(fakeTx, {
      projectId: "proj-1",
      type: "NOTE",
      title: "Обычная заметка",
      content: "Текст",
      agreementStatus: "CONFIRMED",
    });
    expect(h.dbState.insertPayloads[1]).toMatchObject({
      type: "NOTE",
      agreementStatus: null,
    });
  });

  it("supersedes an active agreement by creating a new row and marking the old one REVISED + inactive", async () => {
    const now = new Date();
    h.dbState.selectQueue.push([
      {
        id: "old-note",
        projectId: "proj-1",
        runId: null,
        title: "Старая договорённость",
        content: "10%",
        type: "AGREEMENT",
        agreementStatus: "TENTATIVE",
        supersededById: null,
        isActive: true,
        archivedAt: null,
        metadata: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    h.dbState.insertReturningQueue.push([
      {
        id: "new-note",
        projectId: "proj-1",
        runId: null,
        title: "Новая договорённость",
        content: "15% по договору",
        type: "AGREEMENT",
        agreementStatus: "TENTATIVE",
        supersededById: null,
        isActive: true,
        archivedAt: null,
        metadata: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    h.dbState.updateReturningQueue.push([
      {
        id: "old-note",
        projectId: "proj-1",
        type: "AGREEMENT",
        agreementStatus: "REVISED",
        supersededById: "new-note",
        isActive: false,
      },
    ]);

    const result = await projectNotesRepository.supersede("old-note", {
      title: "Новая договорённость",
      content: "15% по договору",
    });

    expect(result.newNote.id).toBe("new-note");
    expect(result.previousNote.supersededById).toBe("new-note");
    expect(result.previousNote.isActive).toBe(false);
    expect(result.previousNote.agreementStatus).toBe("REVISED");
    expect(h.dbState.updatePayloads[0]).toMatchObject({
      supersededById: "new-note",
      isActive: false,
      agreementStatus: "REVISED",
    });
  });
});

describe("pendingActionsRepository.confirm idempotency & guards", () => {
  const now = new Date("2026-12-30T12:00:00.000Z");
  const future = new Date("2026-12-31T00:00:00.000Z");
  const past = new Date("2026-12-30T11:00:00.000Z");

  it("returns existing task idempotently when pending_action is already APPLIED", async () => {
    h.dbState.selectQueue.push(
      [
        {
          id: "pa-1",
          assistantId: "a-1",
          runId: "r-1",
          actionType: "task.create",
          payload: { title: "Задача" },
          status: "APPLIED",
          candidates: [],
          clarificationQuestion: null,
          resultEntityId: "task-1",
          expiresAt: future,
          resolvedAt: now,
          createdAt: now,
          updatedAt: now,
        },
      ],
      [
        {
          id: "task-1",
          projectId: "proj-1",
          title: "Задача",
          description: null,
          owner: null,
          assignee: "юрист",
          nextStep: null,
          dueDate: "2026-12-31",
          dueTime: "15:00:00",
          dateApproximate: false,
          priority: "NORMAL",
          status: "IN_PROGRESS",
          completedAt: null,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
      ],
    );

    const res = await pendingActionsRepository.confirm("pa-1", now);
    expect(res.alreadyApplied).toBe(true);
    expect(res.createdEntity?.id).toBe("task-1");
    expect(res.createdEntity?.dueTime).toBe("15:00");
    expect(h.dbState.insertPayloads).toHaveLength(0);
  });

  it("rejects confirming an EXPIRED pending_action with 409 and marks it EXPIRED", async () => {
    h.dbState.selectQueue.push([
      {
        id: "pa-expired",
        assistantId: "a-1",
        runId: "r-1",
        actionType: "task.create",
        payload: { title: "Задача", projectId: "p1", dueDate: "2026-12-31" },
        status: "PENDING",
        candidates: [],
        clarificationQuestion: null,
        resultEntityId: null,
        expiresAt: past,
        resolvedAt: null,
        createdAt: past,
        updatedAt: past,
      },
    ]);

    await expect(pendingActionsRepository.confirm("pa-expired", now)).rejects.toMatchObject({
      code: "pending_action_expired",
      statusCode: 409,
    });
    expect(h.dbState.updatePayloads[0]).toMatchObject({ status: "EXPIRED" });
    expect(h.dbState.insertPayloads).toHaveLength(0);
  });

  it("rejects confirming a NEEDS_CLARIFICATION pending_action with 400", async () => {
    h.dbState.selectQueue.push([
      {
        id: "pa-clarify",
        assistantId: "a-1",
        runId: "r-1",
        actionType: "task.create",
        payload: { title: "Заказать плитку", projectId: "p1", dueDate: null },
        status: "NEEDS_CLARIFICATION",
        candidates: [],
        clarificationQuestion: "На какую дату поставить?",
        resultEntityId: null,
        expiresAt: future,
        resolvedAt: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    await expect(pendingActionsRepository.confirm("pa-clarify", now)).rejects.toBeInstanceOf(AppError);
    await expect(
      (async () => {
        h.dbState.selectQueue.push([
          {
            id: "pa-clarify",
            assistantId: "a-1",
            runId: "r-1",
            actionType: "task.create",
            payload: { title: "Заказать плитку", projectId: "p1", dueDate: null },
            status: "NEEDS_CLARIFICATION",
            candidates: [],
            clarificationQuestion: "На какую дату поставить?",
            resultEntityId: null,
            expiresAt: future,
            resolvedAt: null,
            createdAt: now,
            updatedAt: now,
          },
        ]);
        return pendingActionsRepository.confirm("pa-clarify", now);
      })(),
    ).rejects.toMatchObject({
      code: "pending_action_incomplete",
      statusCode: 400,
    });
  });

  it("creates task with owner, assignee, nextStep and marks action APPLIED on valid confirm", async () => {
    h.dbState.selectQueue.push(
      [
        {
          id: "pa-ok",
          assistantId: "a-1",
          runId: "r-1",
          actionType: "task.create",
          payload: {
            title: "Прислать правки в устав АНО",
            description: "По ДвиЗЗ",
            projectId: "proj-dvizz",
            owner: "Разумов",
            assignee: "юрист",
            nextStep: "Написать юристу в Telegram",
            dueDate: "2026-12-31",
            dueTime: "15:00",
            dateApproximate: false,
            priority: "URGENT",
          },
          status: "PENDING",
          candidates: [],
          clarificationQuestion: null,
          resultEntityId: null,
          expiresAt: future,
          resolvedAt: null,
          createdAt: now,
          updatedAt: now,
        },
      ],
      [
        {
          id: "proj-dvizz",
          parentId: null,
          isActive: true,
          archivedAt: null,
        },
      ],
    );

    h.dbState.insertReturningQueue.push([
      {
        id: "created-task-1",
        projectId: "proj-dvizz",
        title: "Прислать правки в устав АНО",
        description: "По ДвиЗЗ",
        owner: "Разумов",
        assignee: "юрист",
        nextStep: "Написать юристу в Telegram",
        dueDate: "2026-12-31",
        dueTime: "15:00:00",
        dateApproximate: false,
        priority: "URGENT",
        status: "IN_PROGRESS",
        completedAt: null,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    h.dbState.updateReturningQueue.push([
      {
        id: "pa-ok",
        assistantId: "a-1",
        runId: "r-1",
        actionType: "task.create",
        payload: { title: "Прислать правки в устав АНО" },
        status: "APPLIED",
        candidates: [],
        clarificationQuestion: null,
        resultEntityId: "created-task-1",
        expiresAt: future,
        resolvedAt: now,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const res = await pendingActionsRepository.confirm("pa-ok", now);
    expect(res.alreadyApplied).toBe(false);
    expect(res.pendingAction.status).toBe("APPLIED");
    expect(res.createdEntity?.id).toBe("created-task-1");
    expect(h.dbState.insertPayloads[0]).toMatchObject({
      projectId: "proj-dvizz",
      title: "Прислать правки в устав АНО",
      owner: "Разумов",
      assignee: "юрист",
      nextStep: "Написать юристу в Telegram",
      priority: "URGENT",
      status: "IN_PROGRESS",
    });
  });
});
