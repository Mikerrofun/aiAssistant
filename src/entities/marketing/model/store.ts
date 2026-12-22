import { create } from "zustand";
import { getTodayKey, isoMinutesAgo, shiftDateKey } from "@/shared/lib/date";
import type { Idea, OwnMaterialInput, Post, PostVersion, Source, SourceChannelKind } from "./types";

const BASE_DAY = getTodayKey();

const IMAGE_SETS = {
  impact: ["/images/cover-impact-forum.png", "/images/cover-impact-roundtable.png"],
  health: ["/images/cover-health-community.png", "/images/cover-health-morning.png"],
  agency: ["/images/cover-agency-workshop.png", "/images/cover-impact-roundtable.png"],
};

function pickImageSet(topic: string): string[] {
  const normalized = topic.toLowerCase();
  if (/(здоров|движен|участник|людям|люди)/.test(normalized)) return [...IMAGE_SETS.health];
  if (/(impact|комитет|преми|первый|созидательн|бизнес)/.test(normalized)) return [...IMAGE_SETS.impact];
  return [...IMAGE_SETS.agency];
}

// Черновик текста для фронтенд-демо. После подключения backend генерацию выполнит AI-сервис.
function buildPostText(topic: string, notes?: string): string {
  const intro = notes?.trim()
    ? notes.trim()
    : `Тема «${topic}» всё чаще звучит в разговорах о социальной ответственности — и это не случайно.`;
  return `${intro}\n\nГлавное здесь — не масштаб, а последовательность: сначала честный разговор о том, зачем это нужно людям, затем конкретные шаги и партнёры, готовые их поддержать.\n\nЕсли тема откликается, приглашаем к разговору: расскажите о своём опыте и предложите идею для следующей публикации.`;
}

// Простая имитация редактора: реальные правки будет формировать AI на сервере.
function reviseText(text: string, remark: string): string {
  const normalized = remark.toLowerCase();
  const paragraphs = text.split("\n\n");

  if (/(короче|сократ|лаконич|убери лишн)/.test(normalized) && paragraphs.length > 2) {
    return paragraphs.slice(0, 2).join("\n\n");
  }

  if (/(призыв|приглас|call|позови)/.test(normalized)) {
    return `${text}\n\nПрисоединяйтесь к ближайшей открытой встрече — даты и регистрация в закреплённом сообщении.`;
  }

  return `${text}\n\nБудем рады вашим мыслям и примерам: делитесь в комментариях, а лучшие идеи возьмём в следующие публикации.`;
}

const POST_CAPITAL_V1 =
  "Созидательный капитал — это не про благотворительность. Это про способность бизнеса создавать ценность вместе с обществом: вкладываться в людей, города и смыслы, которые переживут отчётный период.\n\nКомпании, которые первыми перестраивают стратегию вокруг Impact-повестки, получают сильнейший актив — доверие. Именно оно приводит партнёров, экспертов и новых участников.";

const POST_CAPITAL_V2 = `${POST_CAPITAL_V1}\n\nImpact комитет помогает собрать эти усилия в общую систему: от оценки социального эффекта до признания лучших практик на премии «ПЕРВЫЙ».`;

const POST_PEOPLE_V1 =
  "Любое общественное движение начинается не с устава и структуры, а с людей, которым важно быть рядом и менять что-то вместе.\n\n«Здоровье Здоровых» — это пространство, где забота о себе превращается в общую ответственность.";

const POST_PEOPLE_V2 = `${POST_PEOPLE_V1}\n\nМы начинаем с малого: с привычек, с открытых встреч и с честных разговоров о том, что делает человека сильнее.`;

const POST_PEOPLE_V3 = `${POST_PEOPLE_V2}\n\nПрисоединяйтесь к встречам в вашем городе — расскажем, как проходит встреча, кто ведёт направление и чем можно помочь движению.`;

function createSeedIdeas(): Idea[] {
  return [
    {
      id: "idea-1",
      title: "Здоровье как новая валюта доверия",
      summary:
        "Почему аудитория всё чаще выбирает инициативы, которые говорят о человеке, а не о структуре. Тезисы для поста-манифеста движения.",
      sourceKind: "TELEGRAM",
      sourceLabel: "Telegram · «Социальное партнёрство»",
      sourceUrl: "https://t.me/social_partnership",
      discoveredAt: BASE_DAY,
      status: "IDEA",
    },
    {
      id: "idea-2",
      title: "Как бизнес измеряет созидательный капитал",
      summary:
        "Подборка подходов к оценке социального эффекта: от Impact-отчётности до реестра Impact-компаний.",
      sourceKind: "WEB",
      sourceLabel: "Сайт · Ведомости. Город",
      sourceUrl: "https://www.vedomosti.ru",
      discoveredAt: BASE_DAY,
      status: "IDEA",
    },
    {
      id: "idea-3",
      title: "Движение без бюрократии: три модели региональных отделений",
      summary:
        "Сравнение форматов: координатор, совет, партнёрская площадка. Что выбрать для первых четырёх регионов.",
      sourceKind: "MAX",
      sourceLabel: "MAX · «НКО сегодня»",
      sourceUrl: "https://max.ru/nko_segodnya",
      discoveredAt: BASE_DAY,
      status: "IDEA",
    },
    {
      id: "idea-4",
      title: "Партнёрства с вузами через совместные исследования",
      summary:
        "Как предложить университету прикладную тему и получить экспертизу без бюджета на старте.",
      sourceKind: "TELEGRAM",
      sourceLabel: "Telegram · «Образование и смыслы»",
      sourceUrl: "https://t.me/edu_sense",
      discoveredAt: BASE_DAY,
      status: "IDEA",
    },
    {
      id: "idea-5",
      title: "Как анонсировать премию «ПЕРВЫЙ» в отраслевых медиа",
      summary:
        "Инфоповоды, которые работают без бюджета: экспертный комментарий, история номинанта, разбор критериев.",
      sourceKind: "WEB",
      sourceLabel: "Сайт · Sostav.ru",
      sourceUrl: "https://www.sostav.ru",
      discoveredAt: BASE_DAY,
      status: "IDEA",
    },
    {
      id: "idea-6",
      title: "Истории участников: почему они приходят в движение",
      summary: "Формат коротких интервью с первыми участниками региональных отделений.",
      sourceKind: "OWN",
      sourceLabel: "Собственная идея",
      discoveredAt: shiftDateKey(BASE_DAY, -6),
      status: "DEFERRED",
      deferredUntil: shiftDateKey(BASE_DAY, 3),
      deferredByUser: true,
    },
    {
      id: "idea-7",
      title: "Созидательный капитал: как бизнес становится соавтором перемен",
      summary:
        "Черновик поста о том, как компании создают ценность вместе с обществом и почему это меняет правила игры.",
      sourceKind: "WEB",
      sourceLabel: "Сайт · Ведомости. Город",
      sourceUrl: "https://www.vedomosti.ru",
      discoveredAt: shiftDateKey(BASE_DAY, -1),
      status: "GENERATED",
      postId: "post-1",
    },
    {
      id: "idea-8",
      title: "Почему движение начинается с людей",
      summary: "Манифест движения «Здоровье Здоровых» и приглашение на открытые встречи.",
      sourceKind: "OWN",
      sourceLabel: "Свои материалы",
      discoveredAt: shiftDateKey(BASE_DAY, -3),
      status: "APPROVED",
      postId: "post-2",
    },
  ];
}

function createSeedPosts(): Post[] {
  const capitalImages = [...IMAGE_SETS.impact];
  const peopleImages = [...IMAGE_SETS.health];

  const capitalV1: PostVersion = {
    id: "post-1-v1",
    version: 1,
    text: POST_CAPITAL_V1,
    createdAt: isoMinutesAgo(190),
  };
  const capitalV2: PostVersion = {
    id: "post-1-v2",
    version: 2,
    text: POST_CAPITAL_V2,
    note: "Добавить конкретику: Impact комитет и премия «ПЕРВЫЙ»",
    createdAt: isoMinutesAgo(35),
  };

  const peopleV1: PostVersion = {
    id: "post-2-v1",
    version: 1,
    text: POST_PEOPLE_V1,
    createdAt: isoMinutesAgo(2 * 1440 + 200),
  };
  const peopleV2: PostVersion = {
    id: "post-2-v2",
    version: 2,
    text: POST_PEOPLE_V2,
    note: "Сделать теплее и добавить примеры",
    createdAt: isoMinutesAgo(1560),
  };
  const peopleV3: PostVersion = {
    id: "post-2-v3",
    version: 3,
    text: POST_PEOPLE_V3,
    note: "Добавить призыв присоединиться к встречам",
    createdAt: isoMinutesAgo(1200),
  };

  return [
    {
      id: "post-1",
      ideaId: "idea-7",
      title: "Созидательный капитал: как бизнес становится соавтором перемен",
      status: "GENERATED",
      text: POST_CAPITAL_V2,
      imageUrl: capitalImages[0],
      imageOptions: capitalImages,
      imageVersion: 1,
      sourceLabel: "Сайт · Ведомости. Город",
      versions: [capitalV1, capitalV2],
      createdAt: isoMinutesAgo(190),
      updatedAt: capitalV2.createdAt,
    },
    {
      id: "post-2",
      ideaId: "idea-8",
      title: "Почему движение начинается с людей",
      status: "APPROVED",
      text: POST_PEOPLE_V3,
      imageUrl: peopleImages[0],
      imageOptions: peopleImages,
      imageVersion: 1,
      sourceLabel: "Свои материалы",
      versions: [peopleV1, peopleV2, peopleV3],
      createdAt: peopleV1.createdAt,
      updatedAt: peopleV3.createdAt,
    },
  ];
}

function createSeedSources(): Source[] {
  return [
    {
      id: "source-1",
      kind: "TELEGRAM",
      title: "Социальное партнёрство",
      handle: "@social_partnership",
      enabled: true,
    },
    {
      id: "source-2",
      kind: "TELEGRAM",
      title: "Образование и смыслы",
      handle: "@edu_sense",
      enabled: true,
    },
    {
      id: "source-3",
      kind: "MAX",
      title: "НКО сегодня",
      handle: "max.ru/nko_segodnya",
      enabled: true,
    },
    {
      id: "source-4",
      kind: "WEB",
      title: "Ведомости. Город",
      handle: "vedomosti.ru",
      enabled: true,
    },
    {
      id: "source-5",
      kind: "WEB",
      title: "Sostav.ru",
      handle: "sostav.ru",
      enabled: false,
    },
    {
      id: "source-6",
      kind: "TELEGRAM",
      title: "Impact Review",
      handle: "@impact_review",
      enabled: false,
    },
  ];
}

function makeId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function nextVersionNumber(post: Post): number {
  return post.versions.reduce((max, version) => Math.max(max, version.version), 0) + 1;
}

interface MarketingState {
  ideas: Idea[];
  posts: Post[];
  sources: Source[];
  lastDigestDate: string;
  rejectIdea: (id: string) => void;
  deferIdea: (id: string, days: number) => void;
  deferIdeaUntil: (id: string, dateKey: string) => void;
  createPostFromIdea: (ideaId: string) => string | null;
  createPostFromOwn: (input: OwnMaterialInput) => string;
  revisePost: (postId: string, remark: string) => void;
  updatePostText: (postId: string, text: string) => void;
  regenerateImage: (postId: string) => void;
  approvePost: (postId: string) => void;
  rejectPost: (postId: string) => void;
  addSource: (input: { kind: SourceChannelKind; title: string; handle: string }) => void;
  toggleSource: (id: string) => void;
}

export const useMarketingStore = create<MarketingState>((set, get) => ({
  ideas: createSeedIdeas(),
  posts: createSeedPosts(),
  sources: createSeedSources(),
  lastDigestDate: BASE_DAY,

  rejectIdea: (id) => {
    set((state) => ({
      ideas: state.ideas.map((idea) => (idea.id === id ? { ...idea, status: "REJECTED" } : idea)),
    }));
  },

  deferIdea: (id, days) => {
    get().deferIdeaUntil(id, shiftDateKey(getTodayKey(), days));
  },

  deferIdeaUntil: (id, dateKey) => {
    set((state) => ({
      ideas: state.ideas.map((idea) =>
        idea.id === id
          ? { ...idea, status: "DEFERRED", deferredUntil: dateKey, deferredByUser: true }
          : idea,
      ),
    }));
  },

  createPostFromIdea: (ideaId) => {
    const idea = get().ideas.find((item) => item.id === ideaId);
    if (!idea) return null;

    if (idea.postId) {
      const existing = get().posts.find((post) => post.id === idea.postId);
      if (existing && existing.status !== "REJECTED") return existing.id;
    }

    const now = new Date().toISOString();
    const postId = makeId("post");
    const text = buildPostText(idea.title, idea.summary);
    const imageOptions = pickImageSet(`${idea.title} ${idea.summary}`);
    const post: Post = {
      id: postId,
      ideaId,
      title: idea.title,
      status: "GENERATED",
      text,
      imageUrl: imageOptions[0],
      imageOptions,
      imageVersion: 1,
      sourceLabel: idea.sourceLabel,
      versions: [
        {
          id: `${postId}-v1`,
          version: 1,
          text,
          note: "Сгенерировано по идее",
          createdAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    set((state) => ({
      posts: [post, ...state.posts],
      ideas: state.ideas.map((item) =>
        item.id === ideaId ? { ...item, status: "GENERATED", postId } : item,
      ),
    }));

    return postId;
  },

  createPostFromOwn: ({ title, notes, sourceLabel }) => {
    const now = new Date().toISOString();
    const postId = makeId("post");
    const text = buildPostText(title, notes);
    const imageOptions = pickImageSet(`${title} ${notes}`);
    const post: Post = {
      id: postId,
      title: title.trim(),
      status: "GENERATED",
      text,
      imageUrl: imageOptions[0],
      imageOptions,
      imageVersion: 1,
      sourceLabel: sourceLabel ?? "Свои материалы",
      versions: [
        {
          id: `${postId}-v1`,
          version: 1,
          text,
          note: sourceLabel ? "Сгенерировано по ссылке" : "Сгенерировано по своим материалам",
          createdAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    set((state) => ({ posts: [post, ...state.posts] }));
    return postId;
  },

  revisePost: (postId, remark) => {
    const post = get().posts.find((item) => item.id === postId);
    if (!post) return;
    const now = new Date().toISOString();
    const version: PostVersion = {
      id: `${postId}-v${nextVersionNumber(post)}`,
      version: nextVersionNumber(post),
      text: reviseText(post.text, remark),
      note: remark.trim(),
      createdAt: now,
    };
    set((state) => ({
      posts: state.posts.map((item) =>
        item.id === postId
          ? {
              ...item,
              text: version.text,
              versions: [...item.versions, version],
              updatedAt: now,
            }
          : item,
      ),
    }));
  },

  updatePostText: (postId, text) => {
    const post = get().posts.find((item) => item.id === postId);
    if (!post) return;
    const now = new Date().toISOString();
    const version: PostVersion = {
      id: `${postId}-v${nextVersionNumber(post)}`,
      version: nextVersionNumber(post),
      text,
      note: "Ручная правка",
      createdAt: now,
    };
    set((state) => ({
      posts: state.posts.map((item) =>
        item.id === postId
          ? { ...item, text, versions: [...item.versions, version], updatedAt: now }
          : item,
      ),
    }));
  },

  regenerateImage: (postId) => {
    set((state) => ({
      posts: state.posts.map((post) => {
        if (post.id !== postId) return post;
        const nextVersion = post.imageVersion + 1;
        const nextImage = post.imageOptions[nextVersion % post.imageOptions.length] ?? post.imageUrl;
        return { ...post, imageUrl: nextImage, imageVersion: nextVersion, updatedAt: new Date().toISOString() };
      }),
    }));
  },

  approvePost: (postId) => {
    const post = get().posts.find((item) => item.id === postId);
    if (!post) return;
    const now = new Date().toISOString();
    set((state) => ({
      posts: state.posts.map((item) =>
        item.id === postId ? { ...item, status: "APPROVED", updatedAt: now } : item,
      ),
      ideas: post.ideaId
        ? state.ideas.map((idea) => (idea.id === post.ideaId ? { ...idea, status: "APPROVED" } : idea))
        : state.ideas,
    }));
  },

  rejectPost: (postId) => {
    const post = get().posts.find((item) => item.id === postId);
    if (!post) return;
    const now = new Date().toISOString();
    set((state) => ({
      posts: state.posts.map((item) =>
        item.id === postId ? { ...item, status: "REJECTED", updatedAt: now } : item,
      ),
      ideas: post.ideaId
        ? state.ideas.map((idea) => (idea.id === post.ideaId ? { ...idea, status: "REJECTED" } : idea))
        : state.ideas,
    }));
  },

  addSource: ({ kind, title, handle }) => {
    const source: Source = {
      id: makeId("source"),
      kind,
      title: title.trim(),
      handle: handle.trim(),
      enabled: true,
    };
    set((state) => ({ sources: [...state.sources, source] }));
  },

  toggleSource: (id) => {
    set((state) => ({
      sources: state.sources.map((source) =>
        source.id === id ? { ...source, enabled: !source.enabled } : source,
      ),
    }));
  },
}));
