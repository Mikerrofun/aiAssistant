import { create } from "zustand";
import { getTodayKey, isoMinutesAgo, shiftDateKey } from "@/shared/lib/date";
import type { Project, ProjectEntry, ProjectEntryKind, ProjectInput } from "./types";

const BASE_DAY = getTodayKey();

function createSeedProjects(): Project[] {
  return [
    {
      id: "impact",
      name: "Impact комитет",
      description:
        "Impact и созидательный капитал: Ассамблея народов мира, премия «ПЕРВЫЙ», реестр Impact-компаний и экспертная работа.",
      profile:
        "Стратегия комитета, Ассамблея народов мира, премия «ПЕРВЫЙ», реестр Impact-компаний, экспертный совет, партнёрства.",
      archived: false,
      createdAt: shiftDateKey(BASE_DAY, -120),
    },
    {
      id: "zdorovye",
      name: "Движение «Здоровье Здоровых»",
      description:
        "Создание и развитие общественного движения: стратегия, оргструктура, мероприятия, PR и партнёрства.",
      profile:
        "Миссия движения, региональная структура, АНО, брендинг, мероприятия, привлечение участников и экспертов.",
      archived: false,
      createdAt: shiftDateKey(BASE_DAY, -96),
    },
    {
      id: "ekstrakt",
      name: "Экстракт",
      description:
        "Маркетинговое и рекламное агентство: клиентские проекты, кампании, коммерческие материалы и продажи.",
      profile:
        "Клиенты (включая ЭДАС), медиапланы, стратегии, брендбуки, коммерческие предложения, подрядчики и финансы.",
      archived: false,
      createdAt: shiftDateKey(BASE_DAY, -80),
    },
    {
      id: "remont",
      name: "Ремонт",
      description: "Ремонт квартиры: дизайн, подрядчики, материалы, смета, сроки и приёмка работ.",
      profile: "Планирование, дизайн-проект, строительные работы, закупки, бюджет и договоры.",
      archived: false,
      createdAt: shiftDateKey(BASE_DAY, -40),
    },
    {
      id: "self",
      name: "Саморазвитие",
      description: "Курсы, книги, здоровье, личные цели и освоение новых навыков.",
      profile: "Обучение, интеллектуальное развитие, здоровье и физическая форма, индивидуальные цели.",
      archived: false,
      createdAt: shiftDateKey(BASE_DAY, -60),
    },
    {
      id: "personal-2025",
      name: "Личные дела · 2025",
      description: "Завершённые личные задачи и материалы за 2025 год.",
      profile: "Архив личных дел и завершённых инициатив.",
      archived: true,
      createdAt: shiftDateKey(BASE_DAY, -300),
    },
  ];
}

function createSeedEntries(): ProjectEntry[] {
  return [
    {
      id: "entry-1",
      projectId: "impact",
      kind: "DECISION",
      title: "Формат премии «ПЕРВЫЙ» — 2027",
      body: "Номинации формируются по решению экспертного совета. Церемония награждения проходит в рамках Ассамблеи народов мира.",
      createdAt: isoMinutesAgo(2 * 1440 + 90),
    },
    {
      id: "entry-2",
      projectId: "impact",
      kind: "AGREEMENT",
      title: "Партнёрство с Ассамблеей народов мира",
      body: "Комитет участвует в деловой программе площадки. Координатор от Ассамблеи — Ирина К., созвон по таймингу в четверг.",
      createdAt: isoMinutesAgo(5 * 1440 + 45),
    },
    {
      id: "entry-3",
      projectId: "impact",
      kind: "NOTE",
      title: "Состав экспертного совета",
      body: "Согласованы 7 экспертов, ещё 2 приглашения в процессе. Финальный список нужен до конца месяца.",
      createdAt: isoMinutesAgo(1440 + 120),
    },
    {
      id: "entry-4",
      projectId: "zdorovye",
      kind: "NOTE",
      title: "Региональные отделения",
      body: "Первые четыре региона: Москва, Казань, Ростов-на-Дону, Екатеринбург. В каждом — ответственный координатор.",
      createdAt: isoMinutesAgo(3 * 1440 + 60),
    },
    {
      id: "entry-5",
      projectId: "zdorovye",
      kind: "DECISION",
      title: "Позиционирование движения",
      body: "Ключевая мысль: здоровье человека — условие сильного общества. Во всех материалах говорим о людях, а не о структуре.",
      createdAt: isoMinutesAgo(8 * 1440 + 30),
    },
    {
      id: "entry-6",
      projectId: "ekstrakt",
      kind: "MATERIAL",
      title: "Медиастратегия ЭДАС на 2027 год",
      body: "Клиентская папка: анализ аудиторий, модель продвижения по каналам, медиаплан, бюджет и прогноз эффективности.",
      createdAt: isoMinutesAgo(2 * 1440 + 200),
    },
    {
      id: "entry-7",
      projectId: "ekstrakt",
      kind: "AGREEMENT",
      title: "Сдача медиаплана ЭДАС",
      body: "Финальная версия — до 25 числа, после комментариев клиента. Ответственный — команда стратегии.",
      createdAt: isoMinutesAgo(1440 + 25),
    },
    {
      id: "entry-8",
      projectId: "remont",
      kind: "NOTE",
      title: "Подрядчик по плитке",
      body: "Рекомендация прораба — бригада Сергея. Замер в четверг, смета по работам после замера.",
      createdAt: isoMinutesAgo(1440 + 80),
    },
    {
      id: "entry-9",
      projectId: "remont",
      kind: "DECISION",
      title: "Сантехника в ванной",
      body: "Шкаф под раковину с двумя ящиками, накладная раковина и коллектор скрытого монтажа.",
      createdAt: isoMinutesAgo(4 * 1440 + 15),
    },
  ];
}

function makeId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

interface ProjectState {
  projects: Project[];
  entries: ProjectEntry[];
  createProject: (input: ProjectInput) => string;
  updateProject: (id: string, input: ProjectInput) => void;
  setArchived: (id: string, archived: boolean) => void;
  addEntry: (input: { projectId: string; kind: ProjectEntryKind; title: string; body: string }) => string;
}

export const useProjectStore = create<ProjectState>((set) => ({
  projects: createSeedProjects(),
  entries: createSeedEntries(),
  createProject: (input) => {
    const id = makeId("project");
    const project: Project = {
      id,
      name: input.name.trim(),
      description: input.description.trim(),
      profile: input.profile.trim(),
      archived: false,
      createdAt: getTodayKey(),
    };
    set((state) => ({ projects: [...state.projects, project] }));
    return id;
  },
  updateProject: (id, input) => {
    set((state) => ({
      projects: state.projects.map((project) =>
        project.id === id
          ? {
              ...project,
              name: input.name.trim(),
              description: input.description.trim(),
              profile: input.profile.trim(),
            }
          : project,
      ),
    }));
  },
  setArchived: (id, archived) => {
    set((state) => ({
      projects: state.projects.map((project) => (project.id === id ? { ...project, archived } : project)),
    }));
  },
  addEntry: ({ projectId, kind, title, body }) => {
    const id = makeId("entry");
    const entry: ProjectEntry = {
      id,
      projectId,
      kind,
      title: title.trim(),
      body: body.trim(),
      createdAt: new Date().toISOString(),
    };
    set((state) => ({ entries: [entry, ...state.entries] }));
    return id;
  },
}));
