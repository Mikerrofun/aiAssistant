import type { Idea, Post, PostVersion, Source } from "@/entities/marketing/model/types";
import { getTodayKey, isoMinutesAgo, shiftDateKey } from "@/shared/lib/date";

const BASE_DAY = getTodayKey();

export const COVER_IMAGES = {
  impact: ["/mock/images/cover-impact-forum.png", "/mock/images/cover-impact-roundtable.png"],
  health: ["/mock/images/cover-health-community.png", "/mock/images/cover-health-morning.png"],
  agency: ["/mock/images/cover-agency-workshop.png", "/mock/images/cover-impact-roundtable.png"],
};

const POST_CAPITAL_V1 =
  "Созидательный капитал — это не про благотворительность. Это про способность бизнеса создавать ценность вместе с обществом: вкладываться в людей, города и смыслы, которые переживут отчётный период.\n\nКомпании, которые первыми перестраивают стратегию вокруг Impact-повестки, получают сильнейший актив — доверие. Именно оно приводит партнёров, экспертов и новых участников.";

const POST_CAPITAL_V2 = `${POST_CAPITAL_V1}\n\nImpact комитет помогает собрать эти усилия в общую систему: от оценки социального эффекта до признания лучших практик на премии «ПЕРВЫЙ».`;

const POST_PEOPLE_V1 =
  "Любое общественное движение начинается не с устава и структуры, а с людей, которым важно быть рядом и менять что-то вместе.\n\n«Здоровье Здоровых» — это пространство, где забота о себе превращается в общую ответственность.";

const POST_PEOPLE_V2 = `${POST_PEOPLE_V1}\n\nМы начинаем с малого: с привычек, с открытых встреч и с честных разговоров о том, что делает человека сильнее.`;

const POST_PEOPLE_V3 = `${POST_PEOPLE_V2}\n\nПрисоединяйтесь к встречам в вашем городе — расскажем, как проходит встреча, кто ведёт направление и чем можно помочь движению.`;

export function createSeedIdeas(): Idea[] {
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

export function createSeedPosts(): Post[] {
  const capitalImages = [...COVER_IMAGES.impact];
  const peopleImages = [...COVER_IMAGES.health];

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

export function createSeedSources(): Source[] {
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
