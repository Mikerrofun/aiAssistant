import { describe, expect, it } from "vitest";
import type { ActiveProjectForRouting } from "@/entities/project/model/types";
import type { SimilarActiveTask } from "@/entities/task/model/types";
import {
  buildCalendar,
  formatCalendarForPrompt,
  validateTaskDraft,
} from "@/features/assistant/command-run";
import type { RouterOutput, TaskCreateLlmOutput } from "@/features/assistant/command-run/model/types";

const now = new Date("2026-12-30T09:00:00.000Z"); // 12:00 Europe/Moscow

const projects: ActiveProjectForRouting[] = [
  {
    id: "proj-impact",
    name: "Impact комитет",
    description: "Комитет",
    profile: "Премия ПЕРВЫЙ, Ассамблея народов мира",
  },
  {
    id: "proj-repair",
    name: "Ремонт",
    description: "Квартира",
    profile: "Подрядчики, материалы, смета",
  },
];

function makeRouter(overrides?: Partial<RouterOutput>): RouterOutput {
  return {
    intent: "task.create",
    projectId: "proj-impact",
    projectCandidates: [
      { projectId: "proj-impact", confidence: "high", reason: "Премия ПЕРВЫЙ" },
    ],
    searchKeywords: "премия первый",
    ...overrides,
  };
}

function makeDraft(overrides?: Partial<TaskCreateLlmOutput>): TaskCreateLlmOutput {
  return {
    title: "Подготовить список номинаций премии ПЕРВЫЙ",
    description: "Согласовать с экспертным советом",
    dueDate: "2027-01-05",
    dueTime: "15:30",
    dateApproximate: false,
    priority: "NORMAL",
    clarificationQuestion: null,
    ...overrides,
  };
}

describe("buildCalendar", () => {
  it("builds a 14-day calendar in Europe/Moscow with Russian weekdays and relative labels", () => {
    const calendar = buildCalendar(new Date("2026-12-30T21:30:00.000Z"), "Europe/Moscow", 14);

    // 21:30 UTC on Dec 30 is 00:30 on Dec 31 in Europe/Moscow (UTC+3).
    expect(calendar).toHaveLength(14);
    expect(calendar[0]).toEqual({
      date: "2026-12-31",
      weekdayRu: "четверг",
      relativeLabel: "сегодня",
    });
    expect(calendar[1]).toEqual({
      date: "2027-01-01",
      weekdayRu: "пятница",
      relativeLabel: "завтра",
    });
    expect(calendar[2]).toEqual({
      date: "2027-01-02",
      weekdayRu: "суббота",
      relativeLabel: "послезавтра",
    });
    expect(calendar[3].relativeLabel).toBeNull();
    expect(formatCalendarForPrompt(calendar.slice(0, 2), "Europe/Moscow")).toContain(
      "2026-12-31 — четверг (сегодня)",
    );
  });
});

describe("validateTaskDraft", () => {
  it("returns PENDING with exact date/time and +12h expiresAt when all required fields are valid", () => {
    const proposal = validateTaskDraft({
      draft: makeDraft(),
      router: makeRouter(),
      projects,
      similarTasks: [],
      now,
    });

    expect(proposal.actionType).toBe("task.create");
    expect(proposal.status).toBe("PENDING");
    expect(proposal.clarificationQuestion).toBeNull();
    expect(proposal.payload).toEqual({
      title: "Подготовить список номинаций премии ПЕРВЫЙ",
      description: "Согласовать с экспертным советом",
      projectId: "proj-impact",
      projectName: "Impact комитет",
      dueDate: "2027-01-05",
      dueTime: "15:30",
      dateApproximate: false,
      priority: "NORMAL",
      missingFields: [],
      warnings: [],
    });
    expect(proposal.candidates).toEqual([]);
    expect(proposal.expiresAt.getTime() - now.getTime()).toBe(12 * 60 * 60 * 1000);
  });

  it("preserves approximate date without synthesizing time", () => {
    const proposal = validateTaskDraft({
      draft: makeDraft({
        dueDate: "2027-01-04",
        dueTime: null,
        dateApproximate: true,
        priority: "URGENT",
      }),
      router: makeRouter(),
      projects,
      similarTasks: [],
      now,
    });

    expect(proposal.status).toBe("PENDING");
    expect(proposal.payload.dueDate).toBe("2027-01-04");
    expect(proposal.payload.dueTime).toBeNull();
    expect(proposal.payload.dateApproximate).toBe(true);
    expect(proposal.payload.priority).toBe("URGENT");
  });

  it("resets invalid date and drops dueTime and dateApproximate when dueDate is invalid or missing", () => {
    const proposal = validateTaskDraft({
      draft: makeDraft({
        dueDate: "2026-02-30",
        dueTime: "14:00",
        dateApproximate: true,
      }),
      router: makeRouter(),
      projects,
      similarTasks: [],
      now,
    });

    expect(proposal.payload.dueDate).toBeNull();
    expect(proposal.payload.dueTime).toBeNull();
    expect(proposal.payload.dateApproximate).toBe(false);
    expect(proposal.payload.missingFields).toEqual(["dueDate"]);
    expect(proposal.status).toBe("NEEDS_CLARIFICATION");
    expect(proposal.clarificationQuestion).toContain("срок");
  });

  it("resets malformed dueTime while keeping a valid dueDate", () => {
    const proposal = validateTaskDraft({
      draft: makeDraft({ dueTime: "25:99" }),
      router: makeRouter(),
      projects,
      similarTasks: [],
      now,
    });

    expect(proposal.payload.dueDate).toBe("2027-01-05");
    expect(proposal.payload.dueTime).toBeNull();
    expect(proposal.status).toBe("PENDING");
  });

  it("nullifies unknown projectId, reports missingFields, and exposes project candidates", () => {
    const proposal = validateTaskDraft({
      draft: makeDraft({ title: "  ", dueDate: null, clarificationQuestion: null }),
      router: makeRouter({
        projectId: "non-existent-id",
        projectCandidates: [
          { projectId: "proj-impact", confidence: "medium", reason: "Возможный проект 1" },
          { projectId: "proj-repair", confidence: "low", reason: "Возможный проект 2" },
        ],
      }),
      projects,
      similarTasks: [],
      now,
    });

    expect(proposal.status).toBe("NEEDS_CLARIFICATION");
    expect(proposal.payload.title).toBeNull();
    expect(proposal.payload.projectId).toBeNull();
    expect(proposal.payload.projectName).toBeNull();
    expect(proposal.payload.missingFields).toEqual(["title", "projectId", "dueDate"]);
    expect(proposal.candidates).toEqual([
      {
        kind: "project",
        projectId: "proj-impact",
        name: "Impact комитет",
        confidence: "medium",
        reason: "Возможный проект 1",
      },
      {
        kind: "project",
        projectId: "proj-repair",
        name: "Ремонт",
        confidence: "low",
        reason: "Возможный проект 2",
      },
    ]);
    expect(proposal.clarificationQuestion).toBeTruthy();
  });

  it("adds non-blocking duplicate warnings and prioritizes sameOrNearDate within ±2 days (max 3)", () => {
    const similarTasks: SimilarActiveTask[] = [
      {
        id: "task-far-high",
        projectId: "proj-impact",
        title: "Номинации премии ПЕРВЫЙ (далёкая дата)",
        dueDate: "2027-01-20",
        dueTime: null,
        status: "IN_PROGRESS",
        score: 0.95,
      },
      {
        id: "task-near",
        projectId: "proj-impact",
        title: "Список номинаций премии ПЕРВЫЙ",
        dueDate: "2027-01-06",
        dueTime: null,
        status: "IN_PROGRESS",
        score: 0.6,
      },
      {
        id: "task-same",
        projectId: "proj-impact",
        title: "Проверить номинации премии",
        dueDate: "2027-01-05",
        dueTime: null,
        status: "IN_PROGRESS",
        score: 0.55,
      },
      {
        id: "task-fourth",
        projectId: "proj-impact",
        title: "Ещё одна похожая задача",
        dueDate: "2027-01-25",
        dueTime: null,
        status: "IN_PROGRESS",
        score: 0.56,
      },
      {
        id: "task-low-score",
        projectId: "proj-impact",
        title: "Слабое совпадение",
        dueDate: "2027-01-05",
        dueTime: null,
        status: "IN_PROGRESS",
        score: 0.4,
      },
    ];

    const proposal = validateTaskDraft({
      draft: makeDraft({ dueDate: "2027-01-05" }),
      router: makeRouter(),
      projects,
      similarTasks,
      now,
    });

    expect(proposal.status).toBe("PENDING");
    expect(proposal.payload.warnings).toHaveLength(3);
    expect(proposal.payload.warnings.map((w) => w.taskId)).toEqual([
      "task-near",
      "task-same",
      "task-far-high",
    ]);
    expect(proposal.payload.warnings[0].sameOrNearDate).toBe(true);
    expect(proposal.payload.warnings[1].sameOrNearDate).toBe(true);
    expect(proposal.payload.warnings[2].sameOrNearDate).toBe(false);
    expect(proposal.candidates.filter((c) => c.kind === "similar_task")).toHaveLength(3);
  });
});
