import { describe, expect, it } from "vitest";
import {
  resolveTaskSearchProjectIds,
  type ActiveProjectForRouting,
} from "@/entities/project/model/types";
import type { SimilarActiveTask } from "@/entities/task/model/types";
import {
  buildCalendar,
  formatCalendarForPrompt,
  formatProjectsForPrompt,
  revalidateManualTaskDraft,
  validateTaskDraft,
} from "@/features/assistant/command-run";
import type { RouterOutput, TaskCreateLlmOutput } from "@/features/assistant/command-run/model/types";

const now = new Date("2026-12-30T09:00:00.000Z"); // 12:00 Europe/Moscow

const projects: ActiveProjectForRouting[] = [
  {
    id: "proj-titul",
    parentId: null,
    slug: "olga-titul",
    name: "Ольга Титул — партнёрские проекты",
    description: "Партнёрство",
    profile: "Союз Демография",
    roleSummary: "Ольга — внешний эксперт",
    rules: "Договорённости считать предварительными.",
    priority: "P3",
    lifecycle: "EXPLORATORY",
  },
  {
    id: "proj-impact",
    parentId: null,
    slug: "strateco-impact",
    name: "STRATECO и импакт-компании",
    description: "Комитет",
    profile: "Премия ПЕРВЫЙ, Ассамблея народов мира",
    roleSummary: "Ольга — председатель комитета и внешний партнёр STRATECO",
    rules: "Разделять комитет и коммерческий STRATECO.",
    priority: "P2",
    lifecycle: "PLANNED",
  },
  {
    id: "sub-premiya",
    parentId: "proj-impact",
    slug: null,
    name: "Премия «ПЕРВЫЙ»",
    description: "Премия созидательных компаний",
    profile: "Номинации, лауреаты, церемония",
    roleSummary: null,
    rules: null,
    priority: "P2",
    lifecycle: "TEMPORARY",
  },
  {
    id: "proj-repair",
    parentId: null,
    slug: "repair",
    name: "Ремонт",
    description: "Квартира",
    profile: "Подрядчики, материалы, смета",
    roleSummary: "Ольга — заказчик",
    rules: "Не объединять с Дом и семья.",
    priority: "P1",
    lifecycle: "TEMPORARY",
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
    owner: null,
    assignee: null,
    nextStep: null,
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

describe("project routing tree helpers", () => {
  it("formats a 2-level hierarchy sorted P1 -> P2 -> P3 with role, rules, profile, and subprojects", () => {
    const rendered = formatProjectsForPrompt(projects);

    expect(rendered).toContain("Активные проекты (2 уровня: корневые проекты и их подпроекты):");
    const repairIndex = rendered.indexOf("name: Ремонт | priority: P1 (временный)");
    const stratecoIndex = rendered.indexOf("name: STRATECO и импакт-компании | priority: P2 (плановый)");
    const titulIndex = rendered.indexOf("name: Ольга Титул — партнёрские проекты | priority: P3 (условный)");

    expect(repairIndex).toBeGreaterThan(-1);
    expect(stratecoIndex).toBeGreaterThan(repairIndex);
    expect(titulIndex).toBeGreaterThan(stratecoIndex);
    expect(rendered).toContain("role: Ольга — председатель комитета");
    expect(rendered).toContain("rules: Разделять комитет и коммерческий STRATECO.");
    expect(rendered).toContain("Подпроекты:\n    - id: sub-premiya | name: Премия «ПЕРВЫЙ»");
  });

  it("expands root to [root, ...children] and subproject to [sub, root] in resolveTaskSearchProjectIds", () => {
    expect(resolveTaskSearchProjectIds("proj-impact", projects)).toEqual([
      "proj-impact",
      "sub-premiya",
    ]);
    expect(resolveTaskSearchProjectIds("sub-premiya", projects)).toEqual([
      "sub-premiya",
      "proj-impact",
    ]);
    expect(
      resolveTaskSearchProjectIds(null, projects, ["sub-premiya", "proj-repair"]),
    ).toEqual(["sub-premiya", "proj-impact", "proj-repair"]);
  });
});

describe("validateTaskDraft", () => {
  it("returns PENDING with exact date/time, parent metadata, and +12h expiresAt when all required fields are valid", () => {
    const proposal = validateTaskDraft({
      draft: makeDraft({
        owner: "Разумов",
        assignee: "юрист",
        nextStep: "Отправить устав на проверку",
      }),
      router: makeRouter({
        projectId: "sub-premiya",
        projectCandidates: [{ projectId: "sub-premiya", confidence: "high", reason: "Премия" }],
      }),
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
      projectId: "sub-premiya",
      projectName: "Премия «ПЕРВЫЙ»",
      parentProjectId: "proj-impact",
      parentProjectName: "STRATECO и импакт-компании",
      owner: "Разумов",
      assignee: "юрист",
      nextStep: "Отправить устав на проверку",
      dueDate: "2027-01-05",
      dueTime: "15:30",
      dateApproximate: false,
      priority: "NORMAL",
      reminder: null,
      missingFields: [],
      warnings: [],
    });
    expect(proposal.assistantSummary).toContain("STRATECO и импакт-компании / Премия «ПЕРВЫЙ»");
    expect(proposal.assistantSummary).toContain("исполнитель: юрист");
    expect(proposal.candidates).toEqual([]);
    expect(proposal.expiresAt.getTime() - now.getTime()).toBe(12 * 60 * 60 * 1000);
  });

  it("does not put draft into NEEDS_CLARIFICATION when optional owner/assignee/nextStep are null and deduplicates nextStep === title", () => {
    const proposal = validateTaskDraft({
      draft: makeDraft({
        owner: "  ",
        assignee: null,
        nextStep: "Подготовить список номинаций премии ПЕРВЫЙ",
      }),
      router: makeRouter(),
      projects,
      similarTasks: [],
      now,
    });

    expect(proposal.status).toBe("PENDING");
    expect(proposal.payload.owner).toBeNull();
    expect(proposal.payload.assignee).toBeNull();
    expect(proposal.payload.nextStep).toBeNull();
    expect(proposal.payload.parentProjectId).toBeNull();
    expect(proposal.payload.parentProjectName).toBeNull();
    expect(proposal.payload.missingFields).toEqual([]);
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
          { projectId: "sub-premiya", confidence: "medium", reason: "Возможный подпроект" },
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
        projectId: "sub-premiya",
        name: "STRATECO и импакт-компании / Премия «ПЕРВЫЙ»",
        confidence: "medium",
        reason: "Возможный подпроект",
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

  it("revalidates manual draft patches and transitions NEEDS_CLARIFICATION -> PENDING", () => {
    const initial = validateTaskDraft({
      draft: makeDraft({ dueDate: null }),
      router: makeRouter({ projectId: null }),
      projects,
      similarTasks: [],
      now,
    });
    expect(initial.status).toBe("NEEDS_CLARIFICATION");

    const updated = revalidateManualTaskDraft({
      currentPayload: initial.payload,
      patch: {
        projectId: "sub-premiya",
        dueDate: "2027-01-05",
        assignee: "прораб",
        owner: null,
      },
      projects,
      currentCandidates: initial.candidates,
    });

    expect(updated.status).toBe("PENDING");
    expect(updated.clarificationQuestion).toBeNull();
    expect(updated.payload.projectId).toBe("sub-premiya");
    expect(updated.payload.parentProjectId).toBe("proj-impact");
    expect(updated.payload.parentProjectName).toBe("STRATECO и импакт-компании");
    expect(updated.payload.assignee).toBe("прораб");
    expect(updated.payload.missingFields).toEqual([]);
  });

  it("adds non-blocking duplicate warnings and prioritizes sameOrNearDate within ±2 days (max 3)", () => {
    const similarTasks: SimilarActiveTask[] = [
      {
        id: "task-far-high",
        projectId: "proj-impact",
        title: "Номинации премии ПЕРВЫЙ (далёкая дата)",
        assignee: null,
        dueDate: "2027-01-20",
        dueTime: null,
        status: "IN_PROGRESS",
        score: 0.95,
      },
      {
        id: "task-near",
        projectId: "proj-impact",
        title: "Список номинаций премии ПЕРВЫЙ",
        assignee: null,
        dueDate: "2027-01-06",
        dueTime: null,
        status: "IN_PROGRESS",
        score: 0.6,
      },
      {
        id: "task-same",
        projectId: "proj-impact",
        title: "Проверить номинации премии",
        assignee: "эксперт",
        dueDate: "2027-01-05",
        dueTime: null,
        status: "IN_PROGRESS",
        score: 0.55,
      },
      {
        id: "task-fourth",
        projectId: "proj-impact",
        title: "Ещё одна похожая задача",
        assignee: null,
        dueDate: "2027-01-25",
        dueTime: null,
        status: "IN_PROGRESS",
        score: 0.56,
      },
      {
        id: "task-low-score",
        projectId: "proj-impact",
        title: "Слабое совпадение",
        assignee: null,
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
