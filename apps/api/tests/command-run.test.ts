import { describe, expect, it, vi } from "vitest";
import type { ActiveProjectForRouting } from "@/entities/project/model/types";
import type { SimilarActiveTask } from "@/entities/task/model/types";
import { runCommandRun } from "@/features/assistant/command-run";
import type { CommandRunDeps } from "@/features/assistant/command-run/model/types";
import { CommandPipelineError } from "@/shared/lib/errors";

const now = new Date("2026-12-30T09:00:00.000Z");

const projects: ActiveProjectForRouting[] = [
  {
    id: "d14a61b5-d9b5-4a72-a82a-cb1dd5fb3ab7",
    parentId: null,
    slug: "extract",
    name: "Бизнес и маркетинговая деятельность / Extract",
    description: "Маркетинговое агентство",
    profile: "Клиенты агентства, ЭДАС, медиаплан, презентации",
    roleSummary: "Ольга — владелец и ГД",
    rules: "Не смешивать деньги Extract и личные гонорары.",
    priority: "P1",
    lifecycle: "PERMANENT",
  },
  {
    id: "aaaa1111-1111-4111-8111-111111111111",
    parentId: "d14a61b5-d9b5-4a72-a82a-cb1dd5fb3ab7",
    slug: null,
    name: "ЭДАС",
    description: "Клиент агентства Extract",
    profile: "Медиастратегия и медиаплан на 2027 год",
    roleSummary: null,
    rules: null,
    priority: "P1",
    lifecycle: "TEMPORARY",
  },
  {
    id: "f194a21a-fa6b-476f-88e2-e199ab9301e6",
    parentId: null,
    slug: "repair",
    name: "Ремонт",
    description: "Ремонт квартиры",
    profile: "Подрядчики, материалы, смета",
    roleSummary: "Ольга — заказчик",
    rules: "Не объединять с Дом и семья.",
    priority: "P1",
    lifecycle: "TEMPORARY",
  },
];

function makeDeps(overrides?: Partial<CommandRunDeps>): CommandRunDeps {
  return {
    prompts: {
      getByName: vi.fn(async (name: string) => ({
        text: `system prompt for ${name}`,
        fileVersion: "1",
      })),
    },
    projects: {
      listActiveForRouting: vi.fn(async () => projects),
    },
    context: {
      listRecentInContext: vi.fn(async () => []),
    },
    tasks: {
      findSimilarActiveTasks: vi.fn(async (): Promise<SimilarActiveTask[]> => []),
    },
    callRouterModel: vi.fn(async () => ({
      rawContent: JSON.stringify({
        intent: "task.create",
        projectId: "aaaa1111-1111-4111-8111-111111111111",
        projectCandidates: [
          {
            projectId: "aaaa1111-1111-4111-8111-111111111111",
            confidence: "high",
            reason: "Клиент ЭДАС — подпроект агентства Extract",
          },
        ],
        searchKeywords: "медиаплан ЭДАС",
      }),
      model: "deepseek/deepseek-v4.1-flash-1214",
      usage: { costUsd: 0.00012, promptTokens: 200, completionTokens: 60, reasoningTokens: 0 },
    })),
    callTaskCreateModel: vi.fn(async () => ({
      rawContent: JSON.stringify({
        title: "Согласовать медиаплан для ЭДАС",
        description: "Проверить бюджет на 2027 год",
        owner: null,
        assignee: "аккаунт-менеджер",
        nextStep: "Отправить файл на ревью",
        dueDate: "2026-12-31",
        dueTime: "14:00",
        dateApproximate: false,
        priority: "NORMAL",
        clarificationQuestion: null,
      }),
      model: "deepseek/deepseek-v4.1-flash-1214",
      usage: { costUsd: 0.00018, promptTokens: 300, completionTokens: 90, reasoningTokens: 0 },
    })),
    ...overrides,
  };
}

describe("runCommandRun", () => {
  it("runs happy path with subproject tree-aware retrieval, parent metadata, and assignee", async () => {
    const stageEvents: Array<{ stage: string; costs: Record<string, number | null | undefined> }> = [];
    const deps = makeDeps({
      tasks: {
        findSimilarActiveTasks: vi.fn(async (): Promise<SimilarActiveTask[]> => [
          {
            id: "existing-task-1",
            projectId: "d14a61b5-d9b5-4a72-a82a-cb1dd5fb3ab7",
            title: "Отправить медиаплан ЭДАС",
            assignee: null,
            dueDate: "2026-12-31",
            dueTime: null,
            status: "IN_PROGRESS",
            score: 0.72,
          },
        ]),
      },
    });

    const result = await runCommandRun(
      {
        assistantId: "assistant-1",
        contextTtlMinutes: 180,
        textAfter: "Завтра в 14:00 согласовать медиаплан для ЭДАС и проверить бюджет на 2027 год",
        now,
        timezone: "Europe/Moscow",
        onStageChange: async (stage, partialCosts) => {
          stageEvents.push({ stage, costs: partialCosts });
        },
      },
      deps,
    );

    expect(result.outcome).toBe("proposed");
    expect(result.intent).toBe("task.create");
    expect(result.costs).toEqual({
      commandRouter: 0.00012,
      taskCreate: 0.00018,
    });
    expect(stageEvents).toEqual([
      { stage: "proposing", costs: { commandRouter: 0.00012 } },
    ]);
    // Subproject ЭДАС expands search to both ЭДАС and its parent Extract.
    expect(deps.tasks.findSimilarActiveTasks).toHaveBeenCalledWith({
      query: "медиаплан ЭДАС",
      projectIds: [
        "aaaa1111-1111-4111-8111-111111111111",
        "d14a61b5-d9b5-4a72-a82a-cb1dd5fb3ab7",
      ],
      limit: 5,
    });
    expect(result.proposal).toMatchObject({
      actionType: "task.create",
      status: "PENDING",
      payload: {
        title: "Согласовать медиаплан для ЭДАС",
        projectId: "aaaa1111-1111-4111-8111-111111111111",
        projectName: "ЭДАС",
        parentProjectId: "d14a61b5-d9b5-4a72-a82a-cb1dd5fb3ab7",
        parentProjectName: "Бизнес и маркетинговая деятельность / Extract",
        owner: null,
        assignee: "аккаунт-менеджер",
        nextStep: "Отправить файл на ревью",
        dueDate: "2026-12-31",
        dueTime: "14:00",
        warnings: [
          expect.objectContaining({
            code: "similar_task_found",
            taskId: "existing-task-1",
            sameOrNearDate: true,
          }),
        ],
      },
    });
    // Ensure parent contour rules were injected into taskCreate user prompt.
    const taskCreateUserMsg = (deps.callTaskCreateModel as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]?.messages?.[1]?.content;
    expect(taskCreateUserMsg).toContain("Родительский проект: Бизнес и маркетинговая деятельность / Extract");
    expect(taskCreateUserMsg).toContain("Не смешивать деньги Extract и личные гонорары.");
  });

  it("stops after router on intent=unknown without calling retrieval or taskCreate LLM", async () => {
    const deps = makeDeps({
      callRouterModel: vi.fn(async () => ({
        rawContent: JSON.stringify({
          intent: "unknown",
          projectId: null,
          projectCandidates: [],
          searchKeywords: "",
        }),
        model: "deepseek/deepseek-v4.1-flash-1214",
        usage: { costUsd: 0.00008, promptTokens: 150, completionTokens: 30, reasoningTokens: 0 },
      })),
    });

    const onStageChange = vi.fn();
    const result = await runCommandRun(
      {
        assistantId: "assistant-1",
        contextTtlMinutes: 180,
        textAfter: "Привет, как дела?",
        now,
        onStageChange,
      },
      deps,
    );

    expect(result.outcome).toBe("ignored");
    expect(result.intent).toBe("unknown");
    expect(result.proposal).toBeNull();
    expect(result.costs).toEqual({ commandRouter: 0.00008 });
    expect(deps.tasks.findSimilarActiveTasks).not.toHaveBeenCalled();
    expect(deps.callTaskCreateModel).not.toHaveBeenCalled();
    expect(onStageChange).not.toHaveBeenCalled();
  });

  it("throws prompt_not_configured when assistant_router prompt is missing", async () => {
    const deps = makeDeps({
      prompts: {
        getByName: vi.fn(async () => null),
      },
    });

    await expect(
      runCommandRun(
        {
          assistantId: "assistant-1",
          contextTtlMinutes: 180,
          textAfter: "Создай задачу",
          now,
        },
        deps,
      ),
    ).rejects.toMatchObject({
      code: "prompt_not_configured",
      commandCode: "prompt_not_configured",
    });
  });

  it("skips context loading when contextTtlMinutes is 0", async () => {
    const deps = makeDeps();

    await runCommandRun(
      {
        assistantId: "assistant-1",
        contextTtlMinutes: 0,
        textAfter: "Согласовать медиаплан для ЭДАС завтра",
        now,
      },
      deps,
    );

    expect(deps.context.listRecentInContext).not.toHaveBeenCalled();
  });

  it("retries once on malformed JSON and continues if second attempt is valid", async () => {
    const callRouterModel = vi
      .fn()
      .mockResolvedValueOnce({
        rawContent: "not valid json at all",
        model: "deepseek/deepseek-v4.1-flash-1214",
        usage: { costUsd: 0.00005, promptTokens: 100, completionTokens: 10, reasoningTokens: 0 },
      })
      .mockResolvedValueOnce({
        rawContent: JSON.stringify({
          intent: "unknown",
          projectId: null,
          projectCandidates: [],
          searchKeywords: "",
        }),
        model: "deepseek/deepseek-v4.1-flash-1214",
        usage: { costUsd: 0.00006, promptTokens: 120, completionTokens: 20, reasoningTokens: 0 },
      });

    const deps = makeDeps({ callRouterModel });

    const result = await runCommandRun(
      {
        assistantId: "assistant-1",
        contextTtlMinutes: 180,
        textAfter: "Просто мысли вслух",
        now,
      },
      deps,
    );

    expect(callRouterModel).toHaveBeenCalledTimes(2);
    expect(result.outcome).toBe("ignored");
    expect(result.costs.commandRouter).toBeCloseTo(0.00011, 8);
    expect(result.pipelineStats).toEqual({ commandRouter: ["invalid_json"] });
  });

  it("continues without duplicate matches if similar tasks retrieval throws", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const deps = makeDeps({
      tasks: {
        findSimilarActiveTasks: vi.fn(async () => {
          throw new Error("pg_trgm temporarily unavailable");
        }),
      },
    });

    const result = await runCommandRun(
      {
        assistantId: "assistant-1",
        contextTtlMinutes: 180,
        textAfter: "Согласовать медиаплан для ЭДАС завтра в 14:00",
        now,
      },
      deps,
    );

    expect(result.outcome).toBe("proposed");
    expect(result.proposal?.actionType).toBe("task.create");
    if (result.proposal?.actionType === "task.create") {
      expect(result.proposal.payload.warnings).toEqual([]);
    }
  });

  it("normalizes case-insensitive enums and accepts projectCandidates=null without schema retry", async () => {
    const callRouterModel = vi.fn(async () => ({
      rawContent: JSON.stringify({
        intent: "TASK.CREATE",
        projectId: "d14a61b5-d9b5-4a72-a82a-cb1dd5fb3ab7",
        projectCandidates: null,
        searchKeywords: "медиаплан ЭДАС",
      }),
      model: "deepseek/deepseek-v4.1-flash-1214",
      usage: { costUsd: 0.0001, promptTokens: 150, completionTokens: 40, reasoningTokens: 0 },
    }));
    const callTaskCreateModel = vi.fn(async () => ({
      rawContent: JSON.stringify({
        title: "Согласовать медиаплан для ЭДАС",
        description: null,
        owner: null,
        assignee: null,
        nextStep: null,
        dueDate: "2026-12-31",
        dueTime: null,
        dateApproximate: false,
        priority: "urgent",
        clarificationQuestion: null,
      }),
      model: "deepseek/deepseek-v4.1-flash-1214",
      usage: { costUsd: 0.0001, promptTokens: 180, completionTokens: 50, reasoningTokens: 0 },
    }));

    const result = await runCommandRun(
      {
        assistantId: "assistant-1",
        contextTtlMinutes: 0,
        textAfter: "Срочно завтра согласовать медиаплан для ЭДАС",
        now,
      },
      makeDeps({ callRouterModel, callTaskCreateModel }),
    );

    expect(callRouterModel).toHaveBeenCalledTimes(1);
    expect(callTaskCreateModel).toHaveBeenCalledTimes(1);
    const taskCreateSystemMessage = (callTaskCreateModel.mock.calls[0] as any)?.[0]?.messages?.[0]?.content;
    expect(taskCreateSystemMessage).toContain("system prompt for agent_handlers_base");
    expect(taskCreateSystemMessage).toContain("system prompt for agent_task_create");
    expect(taskCreateSystemMessage).toContain("system prompt for agent_reminder_rules");
    expect(taskCreateSystemMessage.indexOf("agent_task_create")).toBeLessThan(
      taskCreateSystemMessage.indexOf("agent_reminder_rules"),
    );
    expect(result.pipelineStats).toEqual({});
    expect(result.proposal?.actionType).toBe("task.create");
    if (result.proposal?.actionType === "task.create") {
      expect(result.proposal.payload.priority).toBe("URGENT");
    }
  });

  it("throws CommandPipelineError(command_failed) when router exhausts invalid JSON attempts", async () => {
    const deps = makeDeps({
      callRouterModel: vi.fn(async () => ({
        rawContent: "{broken",
        model: "deepseek/deepseek-v4.1-flash-1214",
        usage: { costUsd: 0.00005, promptTokens: 100, completionTokens: 10, reasoningTokens: 0 },
      })),
    });

    await expect(
      runCommandRun(
        {
          assistantId: "assistant-1",
          contextTtlMinutes: 180,
          textAfter: "Создай задачу",
          now,
        },
        deps,
      ),
    ).rejects.toBeInstanceOf(CommandPipelineError);
  });
});
