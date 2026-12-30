import { sql } from "drizzle-orm";
import { closeDb, getDb } from "@/shared/db/client";
import {
  pendingActions,
  projectNotes,
  projects,
  reminders,
  searchEmbeddings,
  tasks,
} from "@/shared/db/schema";
import { loadProjectEnv } from "@/shared/lib/load-env";

export type CanonicalProjectSeed = {
  slug: string;
  name: string;
  priority: "P1" | "P2" | "P3";
  lifecycle: "PERMANENT" | "TEMPORARY" | "PLANNED" | "SUPPORTING" | "EXPLORATORY";
  description: string;
  roleSummary: string;
  rules: string;
  profile: string;
};

export const CANONICAL_PROJECTS: readonly CanonicalProjectSeed[] = [
  {
    slug: "dvizz",
    name: "Движение «Здоровье Здоровых» (ДвиЗЗ)",
    priority: "P1",
    lifecycle: "PERMANENT",
    description:
      "Общественное движение федерального уровня, объединяющее людей, науку, бизнес и организации для формирования культуры сохранения здоровья.",
    roleSummary:
      "Ольга — федеральный координатор и фактический операционный организатор. Официальный лидер — Вячеслав Фетисов; президент — академик Александр Николаевич Разумов.",
    rules:
      "Различать официальные роли руководителей (Фетисов, Разумов) и фактическую операционную роль Ольги. Вести поручения, протоколы, сроки, ответственных, реестр партнёров, организационные и финансовые задачи отдельно от личных и агентских контуров.",
    profile:
      "Организационное становление и юридическое оформление (регистрация АНО, устав, юр. адрес, нотариус), команда и финансы, стратегия и планирование, экспертные и общественные структуры (оргкомитет, экспертный совет), партнёрства и региональная сеть, мероприятия и просвещение (форумы, саммиты), тактическая медицина и первая помощь, бренд, сайт, логотип, брендбук, PR и коммуникации.",
  },
  {
    slug: "extract",
    name: "Бизнес и маркетинговая деятельность / Extract",
    priority: "P1",
    lifecycle: "PERMANENT",
    description:
      "Extract («Экстракт») — креативно-маркетинговое агентство, собственный бизнес Ольги.",
    roleSummary:
      "Ольга — владелец, генеральный директор, основной маркетинговый эксперт, руководитель проектов и ключевой участник продаж и развития клиентской базы.",
    rules:
      "Отдельно фиксировать роль Ольги в каждой сделке. Категорически не смешивать деньги Extract с личными комиссионными и гонорарами. Клиентские проекты (например, ЭДАС) вести как подпроекты внутри Extract.",
    profile:
      "Развитие агентства и продажи (воронка, переговоры, тендеры, сделки), стратегический маркетинг и консалтинг, клиентские проекты и папки заказчиков (например, клиент ЭДАС — медиастратегия и медиаплан на 2027 год), управление подрядчиками и партнёрами, КП, презентации, портфолио, медиапланы, брендбуки, аналитика, договоры и акты, доходы/расходы, контроль качества.",
  },
  {
    slug: "strateco-impact",
    name: "STRATECO и импакт-компании",
    priority: "P2",
    lifecycle: "PLANNED",
    description:
      "Взаимодействие с международным проектным офисом STRATECO и инициативы по развитию сообщества импакт-компаний и созидательного бизнеса (включая Impact комитет).",
    roleSummary:
      "Ольга — внешний партнёр STRATECO, эксперт и возможный подрядчик, привлекающий клиентов (не совладелец и официально не входит в юр./управленческую структуру STRATECO). Отдельно Ольга возглавляет комитет по работе с импакт-компаниями и созидательным бизнесом Ассамблеи народов мира (назначение связано с Екатериной Гребенсковой).",
    rules:
      "Жёстко разделять общественную роль в комитете Ассамблеи народов мира и коммерческое/экспертное взаимодействие со STRATECO. Условия каждой коммерческой сделки фиксировать отдельно и не смешивать с общественной деятельностью и деньгами Extract.",
    profile:
      "STRATECO, Impact комитет, комитет по импакт-компаниям и созидательному бизнесу, Ассамблея народов мира, Екатерина Гребенскова, Премия «ПЕРВЫЙ» (номинации, лауреаты, церемония), реестр созидательных/Impact-компаний, заявки и экспертная оценка, отчётность и регламенты, мероприятия, PR, партнёрства, привлечение компаний в экосистему STRATECO.",
  },
  {
    slug: "olga-titul",
    name: "Ольга Титул — партнёрские проекты",
    priority: "P3",
    lifecycle: "EXPLORATORY",
    description:
      "Формирующееся партнёрское взаимодействие с Ольгой Титул по бизнес-направлениям и по линии Союза «Демография». Условия не определены.",
    roleSummary:
      "Ольгу приглашают как партнёра, маркетингового эксперта и человека с деловыми связями (экспертные, коммерческие, организационные, управленческие задачи). Юридический статус и модель оплаты пока не определены.",
    rules:
      "НЕ считать устные и предварительные договорённости согласованными до явного подтверждения (статус TENTATIVE). Оценивать затраты времени, ресурсов, ответственность, юридическое оформление и модель оплаты. Приоритет P3: до согласования условий не отдавать направлению большой объём времени.",
    profile:
      "Ольга Титул, Союз «Демография», уточнение состава направлений и ожидаемых результатов, маркетинговая экспертиза, развитие и продвижение, привлечение партнёров и клиентов, возможная организационная поддержка, предварительные предложения и согласование границ участия.",
  },
  {
    slug: "home-family",
    name: "Дом и семья",
    priority: "P2",
    lifecycle: "SUPPORTING",
    description:
      "Организация повседневной жизни семьи и домашних дел в общем пространстве проживания.",
    roleSummary:
      "Ольга планирует и координирует личные и семейные задачи; конкретные исполнители и распределение обязанностей могут различаться.",
    rules:
      "Не объединять повседневные бытовые дела с временным проектом «Ремонт» и с проектом «Саморазвитие». Принимать задачи в свободной форме, фиксировать исполнителя, списки покупок, семейные даты и напоминания.",
    profile:
      "Домашнее хозяйство (уборка, стирка, приготовление еды, бытовые покупки, продукты, порядок и организация пространства), семейные дела (дни рождения, даты, праздники, встречи, поездки, отпуск, совместные планы, семейные поручения и договорённости).",
  },
  {
    slug: "repair",
    name: "Ремонт",
    priority: "P1",
    lifecycle: "TEMPORARY",
    description:
      "Временный проект по выполнению ремонтных и связанных с ними работ в квартире. Закрыть после завершения.",
    roleSummary:
      "Ольга — заказчик и координатор; исполнители, прорабы, мастера, дизайнеры и подрядчики фиксируются по мере появления.",
    rules:
      "Не объединять с «Дом и семья». Вести этапы, контрольные точки, смету/бюджет, оплаты, закупки, контакты и обязательства подрядчиков, приёмку и замечания. После завершения работ сохранить всю историю и перевести проект в архив.",
    profile:
      "Этапы и график работ, дизайн и интерьер (планировка, визуализации), строительные работы (прораб, черновая/чистовая электрика, сантехника), материалы и оборудование (керамогранит, плитка, мебель, техника, освещение), подрядчики и поставщики, смета/бюджет/оплаты, договоры/счета/чеки/гарантии, контроль качества и приёмка.",
  },
  {
    slug: "self-development",
    name: "Саморазвитие и личная эффективность",
    priority: "P2",
    lifecycle: "SUPPORTING",
    description:
      "Системное развитие личных, интеллектуальных и профессиональных навыков, повышение качества жизни, здоровье и формирование полезных привычек.",
    roleSummary:
      "Ольга — владелец личных целей и участник всех планов; ИИ-помощник помогает планировать и отслеживать прогресс.",
    rules:
      "ОБЯЗАТЕЛЬНОЕ ПРАВИЛО БЕЗОПАСНОСТИ: напоминания о лекарствах и добавках — строго по схеме, подтверждённой пользователем или медицинским специалистом; категорически запрещено самостоятельно менять дозировки, кратность и назначения. Не смешивать с «Дом и семья».",
    profile:
      "Образование и обучение (курсы, учебный план), интеллектуальное развитие (книги, лекции, исследования), профессиональное развитие, изучение новых инструментов и ИИ, личностные и коммуникативные навыки, здоровье, питание, снижение веса, сон, фитнес, бассейн и календарь тренировок, привычки, режим, лекарства и добавки (только по подтверждённой схеме), личные цели.",
  },
];

export type SyncProjectsResult = {
  reset: boolean;
  projects: Array<{ id: string; slug: string | null; name: string; priority: string; lifecycle: string }>;
};

export async function syncProjectsMap(options?: { reset?: boolean }): Promise<SyncProjectsResult> {
  const reset = options?.reset === true;
  const db = getDb();

  const synced = await db.transaction(async (tx) => {
    if (reset) {
      await tx.delete(searchEmbeddings);
      await tx.delete(reminders);
      await tx.delete(tasks);
      await tx.delete(projectNotes);
      // Delete subprojects first because parent_id has ON DELETE RESTRICT.
      await tx.delete(projects).where(sql`${projects.parentId} IS NOT NULL`);
      await tx.delete(projects);
      // Expire open pending_actions that referenced deleted test project UUIDs.
      await tx
        .update(pendingActions)
        .set({
          status: "EXPIRED",
          resolvedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(sql`${pendingActions.status} IN ('PENDING', 'NEEDS_CLARIFICATION')`);
    }

    const results: SyncProjectsResult["projects"] = [];
    const now = new Date();

    for (const item of CANONICAL_PROJECTS) {
      const [row] = await tx
        .insert(projects)
        .values({
          parentId: null,
          slug: item.slug,
          name: item.name,
          priority: item.priority,
          lifecycle: item.lifecycle,
          description: item.description,
          roleSummary: item.roleSummary,
          rules: item.rules,
          profile: item.profile,
          isActive: true,
          archivedAt: null,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: projects.slug,
          targetWhere: sql`${projects.slug} IS NOT NULL`,
          set: {
            name: item.name,
            priority: item.priority,
            lifecycle: item.lifecycle,
            description: item.description,
            roleSummary: item.roleSummary,
            rules: item.rules,
            profile: item.profile,
            updatedAt: now,
          },
        })
        .returning({
          id: projects.id,
          slug: projects.slug,
          name: projects.name,
          priority: projects.priority,
          lifecycle: projects.lifecycle,
        });

      results.push(row);
    }

    return results;
  });

  return { reset, projects: synced };
}

async function main() {
  loadProjectEnv();
  const reset = process.argv.includes("--reset");
  const result = await syncProjectsMap({ reset });
  console.log(
    `[sync-projects] mode=${result.reset ? "reset" : "upsert"} count=${result.projects.length}`,
  );
  for (const project of result.projects) {
    console.log(
      `  - ${project.priority} [${project.lifecycle}] ${project.slug}: ${project.name} (${project.id})`,
    );
  }
}

const isMain =
  typeof process.argv[1] === "string" &&
  (process.argv[1].endsWith("sync-projects-map.ts") ||
    process.argv[1].endsWith("sync-projects-map.js"));

if (isMain) {
  main()
    .catch((error) => {
      console.error(
        "[sync-projects] failed:",
        error instanceof Error ? error.message : "unknown error",
      );
      process.exitCode = 1;
    })
    .finally(async () => {
      await closeDb();
    });
}
