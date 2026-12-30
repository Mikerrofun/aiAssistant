# FirstandRefactoring — план рефакторинга Фазы 1 (Карта проектов, подпроекты, Notes, Tasks, CommandRun)

**Дата:** 30.12.2026  
**Статус:** утверждённый план реализации (Фаза 1: 1A + 1B выполняются целиком единой итерацией), готово к реализации  
**Базовый документ:** [`docs/MainPlan.md`](../../MainPlan.md) (версия 1.1, §7.8, §10, §14)  
**Предыдущий срез:** [`docs/first-agent-hand/feature/FirstAgentHand.md`](../../first-agent-hand/feature/FirstAgentHand.md) (ветка `FirstHandle`)

---

## 0. Зачем и что должно получиться

В срезе `FirstAgentHand` пайплайн `AssistantRun → CommandRun (routing → proposing) → pending_actions` был запущен на плоской модели из 5 проектов ([`ProjectsLittleData.md`](../../../ProjectsLittleData.md)) и базовых таблицах `projects`, `tasks`, `project_notes`.

После получения нового ТЗ **«Карта проектов и приоритеты»** требуется привести фундамент системы в соответствие с реальной структурой работы Ольги, не переписывая рабочее ядро и не раздувая Фазу 1 в CRM/финансы/привычки (они зафиксированы в Фазах 2–3 в [`MainPlan.md`](../../MainPlan.md)).

### Что входит в Фазу 1

Реализуется **единым сквозным заходом** (два логических слоя — `1A` бэкенд/БД/CommandRun и `1B` HTTP API + UI + карточки подтверждения на `/agent`):

- **Слой 1A — БД, данные 7 проектов, Notes/Tasks и рефакторинг `CommandRun`:**
  1. SQL-миграция **`0006_project_hierarchy_and_notes_v2.sql`** и синхронизация Drizzle-схемы:
     - **Подпроекты (`projects.parent_id`)** со строгим ограничением глубины **≤ 2 уровня** (`Проект → Подпроект`), защищённым и в коде, и триггером PostgreSQL.
     - **Метаданные проектов:** `slug`, `priority` (`P1 | P2 | P3`), `lifecycle` (`PERMANENT | TEMPORARY | PLANNED | SUPPORTING | EXPLORATORY`), `role_summary` (роль Ольги и официальные роли), `rules` (границы контура и правила ИИ).
     - **Миграция `project_notes`:** статус договорённостей `agreement_status` (`TENTATIVE | CONFIRMED | REVISED | CANCELLED`), история замен без потери старой версии (`superseded_by_id`), мягкое архивирование (`is_active`, `archived_at`) и `metadata` (`jsonb`).
     - **Ответственность в `tasks`:** поля `owner`, `assignee`, `next_step`.
  2. **Полный сброс тестовых проектов и запись 7 новых канонических проектов** (со стабильными `slug` и свежими UUID; последующие прогоны идемпотентны через `ON CONFLICT (slug) DO UPDATE`) и обновление [`ProjectsLittleData.md`](../../../ProjectsLittleData.md) до v2.0.
  3. **Новый доменный репозиторий `entities/project-note/`** и расширение `entities/project/`, `entities/task/`, `entities/pending-action/`.
  4. **Рефакторинг `CommandRun` (`routing → retrieval → proposing → validateTaskDraft`):**
     - 2-уровневое дерево проектов в промпте `assistant_router` (с `priority`, `lifecycle`, `role_summary`, `rules` и вложенными подпроектами);
     - фильтрация подпроектов архивных родителей;
     - tree-aware поиск похожих задач через границу корень ↔ подпроект;
     - извлечение и валидация `owner`, `assignee`, `nextStep` + денормализация `parentProjectId` / `parentProjectName` в `TaskCreatePayload`;
     - обновление системных промптов `assistant_router` и `agent_task_create` (включая разведение контуров и предохранитель по лекарствам/добавкам и предварительным договорённостям).
  5. Обновление Vitest-тестов и dry-run сценариев ([`Data/first-agent-hand/run-dry-run.ts`](../../../Data/first-agent-hand/run-dry-run.ts)).

- **Слой 1B — HTTP API, подтверждения (`pending_actions`) и подключение `apps/web` к реальной БД:**
  1. REST-эндпоинты в `apps/api/src/app/routes/`:
     - `projects` (дерево, карточка с подпроектами, создание корня/подпроекта с проверкой глубины ≤ 2, редактирование, архив/восстановление);
     - `project-notes` (список с фильтрами, создание с дефолтом `TENTATIVE` для `AGREEMENT`, подтверждение договорённости, замена `supersede` с сохранением истории, архив);
     - `tasks` (единый список, создание, редактирование, смена статуса);
     - `pending-actions` (список ожидающих подтверждения, карточка, ручное редактирование черновика с повторной серверной валидацией, атомарное идемпотентное подтверждение `confirm` с созданием задачи в `tasks`, отмена `cancel`).
  2. Подключение `apps/web` (`/projects`, `/projects/[id]`, `/projects/new`, `/tasks`, `/agent`) к реальному API вместо пустых in-memory Zustand-сторов, включая **интерактивные карточки подтверждения `pending_actions` на `/agent`**, подпроекты, приоритеты `P1/P2/P3`, исполнителей и статусы договорённостей.

### Что осознанно НЕ входит в Фазу 1

- Инструменты AI-агента `project.create`, `project.add_information`, `project.search`, `task.update`/`complete` (Фаза 2; в Фазе 1 закладываются только совместимые схемы/типы и БД-фундамент).
- Еженедельный обзор и календарный вид с проверкой конфликтов времени (Фаза 2).
- Повторяющиеся задачи, трекер привычек, медицинские схемы, финансовые контуры/бюджеты, воронка сделок Extract, справочник контактов/организаций, списки покупок, этапы «Ремонта» (Фаза 3, см. [`MainPlan.md §14.8`](../../MainPlan.md)).

---

## 1. Контекст кода: что изучить перед реализацией

### 1.1. База данных, миграции и сид
- `apps/api/src/shared/db/schema/projects.ts` — таблицы `projects`, `tasks`, `reminders`, `projectNotes` и их enum-ы/индексы.
- `apps/api/src/shared/db/schema/search.ts` — `searchEmbeddings` (уже ссылается на `projects.id` — автоматически поддерживает подпроекты без изменений DDL).
- `apps/api/src/shared/db/schema/assistant.ts` — `pendingActions`, `assistantContext`, `assistantRuns`.
- `apps/api/drizzle/0004_sync_core_tables.sql` и `apps/api/drizzle/0005_agent_search_and_context_sync.sql` — актуальное состояние SQL-миграций и `apps/api/drizzle/meta/_journal.json`.
- `apps/api/src/shared/db/seed.ts` — сидирование промптов (`upsertPromptWithAutoVersion`), `ASSISTANT_TOOLS`.

### 1.2. Бэкенд-сущности и `CommandRun`
- `apps/api/src/entities/project/model/types.ts` и `api/projects.repository.ts` — `ActiveProjectForRouting`, `listActiveForRouting()`.
- `apps/api/src/entities/task/model/types.ts` и `api/tasks.repository.ts` — `findSimilarActiveTasks()`.
- `apps/api/src/entities/pending-action/model/types.ts` и `api/pending-actions.repository.ts` — `TaskCreatePayload`, `PendingActionCandidate`.
- `apps/api/src/features/assistant/command-run/lib/format-context.ts` — `formatProjectsForPrompt()`.
- `apps/api/src/features/assistant/command-run/router/index.ts` — `buildRouterUserMessage()`, `sanitizeRouterProjects()`, `runRouter()`.
- `apps/api/src/features/assistant/command-run/handlers/task-create/index.ts` и `validate-draft.ts` — `retrieve`, `propose`, `validateTaskDraft()`.
- `apps/api/src/features/assistant/command-run/model/schemas.ts` и `types.ts` — Zod-схемы и контракты `CommandRun`.
- `apps/api/src/app/app.ts` — регистрация HTTP-маршрутов Fastify.

### 1.3. Промпты и проверки
- `docs/Prompt/AssistantRouter.md` — промпт `assistant_router`.
- `docs/Prompt/AgentTaskCreate.md` — промпт `agent_task_create`.
- `Data/first-agent-hand/run-dry-run.ts` — 5 текущих UUID проектов и сценарии S1–S8.
- `ProjectsLittleData.md` — старая карта 5 проектов v1.0.

### 1.4. Фронтенд (для подэтапа 1B)
- `apps/web/src/entities/project/model/types.ts`, `store.ts` и `ui/project-card.tsx`.
- `apps/web/src/entities/task/model/types.ts`, `store.ts` и `ui/task-item.tsx`.
- `apps/web/src/views/projects/ui/projects-page.tsx`.
- `apps/web/src/views/project-detail/ui/project-detail-page.tsx`, `project-overview.tsx`, `project-materials-section.tsx`, `project-tasks-section.tsx`.
- `apps/web/src/features/project-form/ui/project-form.tsx` и `features/project-entries/ui/add-entry-sheet.tsx`.
- `apps/web/src/views/tasks/ui/tasks-page.tsx` и `tasks-groups.tsx`.
- `apps/web/src/views/agent/ui/agent-page.tsx`.

---

## 2. Утверждённые решения

Все 4 стартовых вопроса согласованы (30.12.2026) и зафиксированы как обязательные требования:

1. **Замена старых тестовых проектов в БД:** существующие тестовые проекты (и зависимые тестовые строки задач/заметок/эмбеддингов) **полностью удаляются**, после чего записываются 7 свежих канонических проектов с новыми UUID и стабильными `slug`. Дальнейшие прогоны скрипта синхронизации работают идемпотентно (`ON CONFLICT (slug) DO UPDATE`).
2. **Ответственность в `tasks` (`owner` / `assignee`) и карточка подтверждения:**
   - В БД и `pending_actions.payload`: `owner = NULL` означает Ольгу (владелец по умолчанию); `owner` заполняется только если явно указан другой владелец/инициатор. `assignee = NULL` означает, что исполнитель не вынесен на другого человека (по умолчанию выполняет Ольга); если в запросе указан другой исполнитель («юрист», «прораб», «дизайнер», имя) — в `assignee` записывается именно он.
   - Оба поля (`owner` и `assignee`, а также `nextStep`) **явно выводятся в карточке подтверждения `pending_action` на `/agent`**, доступны пользователю для редактирования до подтверждения (`PATCH /api/pending-actions/:id` и в формах `/tasks/new`, `/tasks/[id]`), а при нажатии «Подтвердить» записываются в таблицу `tasks`.
   - Эти правила и семантика значений (`null` = Ольга по умолчанию vs явный другой владелец/исполнитель) **явно прописываются в системном промпте `agent_task_create`**.
3. **Архивация и восстановление корневого проекта с подпроектами:** при архивации корня дочерние подпроекты **не перезаписываются**, но автоматически скрываются из `listActiveForRouting()` и активных списков задач; при восстановлении корня подпроекты возвращаются в своё прежнее состояние (индивидуально архивированные подпроекты остаются в архиве).
4. **Порядок реализации:** **1A + 1B выполняются вместе единым сквозным заходом** — включая миграцию БД, 7 проектов, `CommandRun`, все REST-ручки (`projects`, `project-notes`, `tasks`, `pending-actions`), механизм подтверждений и их отображение/редактирование в UI на `/agent`.

---

## 3. Проектирование схемы БД и миграции `0006` (Подэтап 1A)

### 3.1. Новые PostgreSQL enum-ы

```sql
CREATE TYPE "public"."project_priority" AS ENUM ('P1', 'P2', 'P3');

CREATE TYPE "public"."project_lifecycle" AS ENUM (
  'PERMANENT',    -- P1 постоянный фокус (Extract, ДвиЗЗ)
  'TEMPORARY',    -- временный проект, закрыть в архив после завершения (Ремонт, разовое мероприятие)
  'PLANNED',      -- плановое направление (STRATECO и импакт-компании)
  'SUPPORTING',   -- поддерживающий постоянный жизненный контур (Дом и семья, Саморазвитие)
  'EXPLORATORY'   -- исследовательский / условный до фиксации условий (Ольга Титул)
);

CREATE TYPE "public"."agreement_status" AS ENUM (
  'TENTATIVE',    -- устная / предварительная договорённость (дефолт для AGREEMENT)
  'CONFIRMED',    -- подтверждена пользователем / зафиксирована
  'REVISED',      -- заменена новой версией (обычно вместе с superseded_by_id)
  'CANCELLED'     -- отменена / не состоялась
);
```

### 3.2. Изменения таблицы `projects`

| Колонка | Тип | Default / Constraint | Назначение |
|---|---|---|---|
| `parent_id` | `uuid` | `NULL`, FK → `projects(id) ON DELETE RESTRICT`, `CHECK (parent_id IS NULL OR parent_id <> id)` | `NULL` = корневой проект (уровень 1); UUID корня = подпроект (уровень 2) |
| `slug` | `text` | `NULL`, `UNIQUE INDEX WHERE slug IS NOT NULL` | Стабильный технический ключ для 7 базовых проектов (`dvizz`, `extract`, `strateco-impact`, `olga-titul`, `home-family`, `repair`, `self-development`), чтобы переименование `name` не ломало сиды и интеграции |
| `priority` | `project_priority` | `NOT NULL DEFAULT 'P2'` | Уровень приоритета (`P1`, `P2`, `P3`) |
| `lifecycle` | `project_lifecycle` | `NOT NULL DEFAULT 'PERMANENT'` | Режим жизненного цикла проекта |
| `role_summary` | `text` | `NULL` | Роль Ольги и официальные роли других лиц (Фетисов, Разумов, Гребенскова и др.) |
| `rules` | `text` | `NULL` | Жёсткие правила и ограничения контура для ИИ (разделение денег, предварительные договорённости, мед. безопасность) |

**Защита инварианта «глубина ≤ 2 уровня» на уровне PostgreSQL (триггер):**

Одного `CHECK`-ограничения недостаточно, чтобы запретить вставку 3-го уровня или перенос родителя с детьми внутрь другого проекта. Поэтому в миграции `0006` добавляется лёгкий `BEFORE INSERT OR UPDATE OF parent_id` триггер:

```sql
CREATE OR REPLACE FUNCTION "public"."enforce_project_max_depth"()
RETURNS trigger AS $$
DECLARE
  parent_parent_id uuid;
  has_children boolean;
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.parent_id = NEW.id THEN
    RAISE EXCEPTION 'Project cannot be its own parent (id=%)', NEW.id;
  END IF;

  SELECT p.parent_id INTO parent_parent_id
  FROM "public"."projects" p
  WHERE p.id = NEW.parent_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent project not found (parent_id=%)', NEW.parent_id;
  END IF;

  IF parent_parent_id IS NOT NULL THEN
    RAISE EXCEPTION 'Maximum project nesting depth is 2 (parent_id=% is already a subproject)', NEW.parent_id;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    SELECT EXISTS (
      SELECT 1 FROM "public"."projects" c WHERE c.parent_id = NEW.id
    ) INTO has_children;

    IF has_children THEN
      RAISE EXCEPTION 'Cannot turn a root project with subprojects into a subproject (id=%)', NEW.id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "projects_enforce_max_depth_trg"
BEFORE INSERT OR UPDATE OF "parent_id" ON "public"."projects"
FOR EACH ROW
EXECUTE FUNCTION "public"."enforce_project_max_depth"();
```

**Индексы `projects`:**
- `projects_parent_id_idx` (`parent_id`)
- `projects_priority_active_idx` (`is_active`, `priority`, `parent_id`)
- `projects_slug_unique_idx` (`UNIQUE (slug) WHERE slug IS NOT NULL`)

### 3.3. Изменения таблицы `tasks`

| Колонка | Тип | Default / Constraint | Назначение |
|---|---|---|---|
| `owner` | `text` | `NULL` | Владелец/инициатор задачи (`NULL` по умолчанию интерпретируется как Ольга) |
| `assignee` | `text` | `NULL` | Исполнитель задачи (Ольга, юрист, прораб, подрядчик, член семьи и т.д.) |
| `next_step` | `text` | `NULL` | Ближайший конкретный следующий шаг для существенной задачи |

**Индексы `tasks`:**
- `tasks_assignee_idx` (`assignee` `WHERE assignee IS NOT NULL AND is_active = true`) — быстрый фильтр задач по исполнителю (для контроля поручений и еженедельного обзора).
- Существующий GIN-индекс `tasks_search_fts_idx` остаётся на `title || ' ' || description` (не требует тяжёлой перестройки при пустой/малой таблице; при желании можно пересоздать с `assignee` и `next_step` в `to_tsvector`).

### 3.4. Изменения таблицы `project_notes` (миграция Notes)

| Колонка | Тип | Default / Constraint | Назначение |
|---|---|---|---|
| `agreement_status` | `agreement_status` | `NULL`, `CHECK (type = 'AGREEMENT' OR agreement_status IS NULL)` | Статус договорённости (`TENTATIVE` по умолчанию в приложении при создании `type = 'AGREEMENT'`, `CONFIRMED` после подтверждения) |
| `superseded_by_id` | `uuid` | `NULL`, FK → `project_notes(id) ON DELETE SET NULL`, `CHECK (superseded_by_id IS NULL OR superseded_by_id <> id)` | Ссылка на новую актуальную версию записи при замене решения/договорённости без стирания истории |
| `is_active` | `boolean` | `NOT NULL DEFAULT true` | `false` для архивных или заменённых (`superseded`) записей |
| `archived_at` | `timestamptz` | `NULL` | Время архивирования или вытеснения новой версией |
| `metadata` | `jsonb` | `NULL` | Структурированные доп. поля: `{ participants?: string[], meetingDate?: string, legalStatus?: string, paymentModel?: string, contour?: "PUBLIC_COMMITTEE" | "COMMERCIAL_STRATECO" | "EXTRACT_BUSINESS" | "PERSONAL_FEES", links?: string[] }` |

**Бэкфилл существующих записей в миграции `0006`:**
- Если в `project_notes` уже есть записи с `type = 'AGREEMENT'` и `agreement_status IS NULL`, проставить им `'TENTATIVE'` (безопасный дефолт: не считать ранее невалидированную договорённость автоматически подтверждённой).

**Индексы `project_notes`:**
- `project_notes_active_idx` (`project_id`, `is_active`, `created_at DESC`)
- `project_notes_type_status_idx` (`project_id`, `type`, `agreement_status`) `WHERE is_active = true`
- `project_notes_superseded_by_idx` (`superseded_by_id`) `WHERE superseded_by_id IS NOT NULL`

### 3.5. Drizzle ORM (`apps/api/src/shared/db/schema/projects.ts`)

- Импортировать `AnyPgColumn`, `check`, `jsonb`, `uniqueIndex` из `drizzle-orm/pg-core`.
- Для self-FK в `projects` и `projectNotes` использовать `(): AnyPgColumn => projects.id` и `(): AnyPgColumn => projectNotes.id`, чтобы TypeScript корректно выводил `ProjectRow` и `ProjectNoteRow`.
- Зарегистрировать миграцию `0006_project_hierarchy_and_notes_v2.sql` в `apps/api/drizzle/meta/_journal.json`.

---

## 4. Сброс старых тестовых проектов и сидирование 7 базовых проектов

Создать скрипт `apps/api/src/scripts/sync-projects-map.ts` (команда `pnpm --filter @ai-assistant/api db:sync-projects`):

1. **Режим разового сброса (`--reset`):** в одной транзакции очищает старые тестовые данные (`DELETE FROM search_embeddings; DELETE FROM reminders; DELETE FROM tasks; DELETE FROM project_notes; DELETE FROM projects;`), обнуляет устаревшие ссылки, а затем вставляет 7 канонических проектов верхнего уровня со свежими UUID и стабильными `slug`.
2. **Штатный идемпотентный режим (без `--reset`):** выполняет `INSERT ... ON CONFLICT (slug) DO UPDATE` для всех 7 базовых проектов, не затрагивая созданные пользователем подпроекты, задачи и заметки.
3. Все 7 проектов создаются с `parent_id = NULL`, `is_active = true`.

### 4.1. Спецификация 7 корневых проектов

| # | `slug` | `name` | `priority` / `lifecycle` |
|---:|---|---|---|
| 1 | `dvizz` | `Движение «Здоровье Здоровых» (ДвиЗЗ)` | `P1` / `PERMANENT` |
| 2 | `extract` | `Бизнес и маркетинговая деятельность / Extract` | `P1` / `PERMANENT` |
| 3 | `strateco-impact` | `STRATECO и импакт-компании` | `P2` / `PLANNED` |
| 4 | `olga-titul` | `Ольга Титул — партнёрские проекты` | `P3` / `EXPLORATORY` |
| 5 | `home-family` | `Дом и семья` | `P2` / `SUPPORTING` |
| 6 | `repair` | `Ремонт` | `P1` / `TEMPORARY` |
| 7 | `self-development` | `Саморазвитие и личная эффективность` | `P2` / `SUPPORTING` |

### 4.2. Содержимое полей `description`, `roleSummary`, `rules`, `profile`

1. **`dvizz` — Движение «Здоровье Здоровых» (ДвиЗЗ)**
   - `description`: Общественное движение федерального уровня, объединяющее людей, науку, бизнес и организации для формирования культуры сохранения здоровья.
   - `roleSummary`: Ольга — федеральный координатор и фактический операционный организатор. Официальный лидер — Вячеслав Фетисов; президент — академик Александр Николаевич Разумов.
   - `rules`: Различать официальные роли руководителей (Фетисов, Разумов) и фактическую операционную роль Ольги. Вести поручения, протоколы, сроки, ответственных, реестр партнёров, организационные и финансовые задачи отдельно от личных и агентских контуров.
   - `profile`: Организационное становление и юридическое оформление (регистрация АНО, устав, юр. адрес, нотариус), команда и финансы, стратегия и планирование, экспертные и общественные структуры (оргкомитет, экспертный совет), партнёрства и региональная сеть, мероприятия и просвещение (форумы, саммиты), тактическая медицина и первая помощь, бренд, сайт, логотип, брендбук, PR и коммуникации.

2. **`extract` — Бизнес и маркетинговая деятельность / Extract**
   - `description`: Extract («Экстракт») — креативно-маркетинговое агентство, собственный бизнес Ольги.
   - `roleSummary`: Ольга — владелец, генеральный директор, основной маркетинговый эксперт, руководитель проектов и ключевой участник продаж и развития клиентской базы.
   - `rules`: Отдельно фиксировать роль Ольги в каждой сделке. Категорически не смешивать деньги Extract с личными комиссионными и гонорарами. Клиентские проекты (например, ЭДАС) вести как подпроекты внутри Extract.
   - `profile`: Развитие агентства и продажи (воронка, переговоры, тендеры, сделки), стратегический маркетинг и консалтинг, клиентские проекты и папки заказчиков (например, клиент ЭДАС — медиастратегия и медиаплан на 2027 год), управление подрядчиками и партнёрами, КП, презентации, портфолио, медиапланы, брендбуки, аналитика, договоры и акты, доходы/расходы, контроль качества.

3. **`strateco-impact` — STRATECO и импакт-компании**
   - `description`: Взаимодействие с международным проектным офисом STRATECO и инициативы по развитию сообщества импакт-компаний и созидательного бизнеса (включая Impact комитет).
   - `roleSummary`: Ольга — внешний партнёр STRATECO, эксперт и возможный подрядчик, привлекающий клиентов (не совладелец и официально не входит в юр./управленческую структуру STRATECO). Отдельно Ольга возглавляет комитет по работе с импакт-компаниями и созидательным бизнесом Ассамблеи народов мира (назначение связано с Екатериной Гребенсковой).
   - `rules`: Жёстко разделять общественную роль в комитете Ассамблеи народов мира и коммерческое/экспертное взаимодействие со STRATECO. Условия каждой коммерческой сделки фиксировать отдельно и не смешивать с общественной деятельностью и деньгами Extract.
   - `profile`: STRATECO, Impact комитет, комитет по импакт-компаниям и созидательному бизнесу, Ассамблея народов мира, Екатерина Гребенскова, Премия «ПЕРВЫЙ» (номинации, лауреаты, церемония), реестр созидательных/Impact-компаний, заявки и экспертная оценка, отчётность и регламенты, мероприятия, PR, партнёрства, привлечение компаний в экосистему STRATECO.

4. **`olga-titul` — Ольга Титул — партнёрские проекты**
   - `description`: Формирующееся партнёрское взаимодействие с Ольгой Титул по бизнес-направлениям и по линии Союза «Демография». Условия не определены.
   - `roleSummary`: Ольгу приглашают как партнёра, маркетингового эксперта и человека с деловыми связями (экспертные, коммерческие, организационные, управленческие задачи). Юридический статус и модель оплаты пока не определены.
   - `rules`: НЕ считать устные и предварительные договорённости согласованными до явного подтверждения (статус TENTATIVE). Оценивать затраты времени, ресурсов, ответственность, юридическое оформление и модель оплаты. Приоритет P3: до согласования условий не отдавать направлению большой объём времени.
   - `profile`: Ольга Титул, Союз «Демография», уточнение состава направлений и ожидаемых результатов, маркетинговая экспертиза, развитие и продвижение, привлечение партнёров и клиентов, возможная организационная поддержка, предварительные предложения и согласование границ участия.

5. **`home-family` — Дом и семья**
   - `description`: Организация повседневной жизни семьи и домашних дел в общем пространстве проживания.
   - `roleSummary`: Ольга планирует и координирует личные и семейные задачи; конкретные исполнители и распределение обязанностей могут различаться.
   - `rules`: Не объединять повседневные бытовые дела с временным проектом «Ремонт» и с проектом «Саморазвитие». Принимать задачи в свободной форме, фиксировать исполнителя, списки покупок, семейные даты и напоминания.
   - `profile`: Домашнее хозяйство (уборка, стирка, приготовление еды, бытовые покупки, продукты, порядок и организация пространства), семейные дела (дни рождения, даты, праздники, встречи, поездки, отпуск, совместные планы, семейные поручения и договорённости).

6. **`repair` — Ремонт**
   - `description`: Временный проект по выполнению ремонтных и связанных с ними работ в квартире. Закрыть после завершения.
   - `roleSummary`: Ольга — заказчик и координатор; исполнители, прорабы, мастера, дизайнеры и подрядчики фиксируются по мере появления.
   - `rules`: Не объединять с «Дом и семья». Вести этапы, контрольные точки, смету/бюджет, оплаты, закупки, контакты и обязательства подрядчиков, приёмку и замечания. После завершения работ сохранить всю историю и перевести проект в архив.
   - `profile`: Этапы и график работ, дизайн и интерьер (планировка, визуализации), строительные работы (прораб, черновая/чистовая электрика, сантехника), материалы и оборудование (керамогранит, плитка, мебель, техника, освещение), подрядчики и поставщики, смета/бюджет/оплаты, договоры/счета/чеки/гарантии, контроль качества и приёмка.

7. **`self-development` — Саморазвитие и личная эффективность**
   - `description`: Системное развитие личных, интеллектуальных и профессиональных навыков, повышение качества жизни, здоровье и формирование полезных привычек.
   - `roleSummary`: Ольга — владелец личных целей и участник всех планов; ИИ-помощник помогает планировать и отслеживать прогресс.
   - `rules`: ОБЯЗАТЕЛЬНОЕ ПРАВИЛО БЕЗОПАСНОСТИ: напоминания о лекарствах и добавках — строго по схеме, подтверждённой пользователем или медицинским специалистом; категорически запрещено самостоятельно менять дозировки, кратность и назначения. Не смешивать с «Дом и семья».
   - `profile`: Образование и обучение (курсы, учебный план), интеллектуальное развитие (книги, лекции, исследования), профессиональное развитие, изучение новых инструментов и ИИ, личностные и коммуникативные навыки, здоровье, питание, снижение веса, сон, фитнес, бассейн и календарь тренировок, привычки, режим, лекарства и добавки (только по подтверждённой схеме), личные цели.

### 4.3. Правило по подпроектам при синхронизации
- **Не создавать** ~40 постоянных разделов из старого `ProjectsLittleData.md` в виде строк-подпроектов в `projects` — они остаются в `profile`.
- Обновить [`ProjectsLittleData.md`](../../../ProjectsLittleData.md) до версии 2.0 (7 проектов + правило 2-уровневых подпроектов), чтобы документация в корне не противоречила БД и `MainPlan.md`.

---

## 5. Рефакторинг бэкенда и `CommandRun` (Подэтап 1A)

### 5.1. `apps/api/src/entities/project/`

**Типы (`model/types.ts`):**
- Добавить `ProjectPriority = "P1" | "P2" | "P3"` и `ProjectLifecycle = "PERMANENT" | "TEMPORARY" | "PLANNED" | "SUPPORTING" | "EXPLORATORY"`.
- Расширить `ActiveProjectForRouting`:
  ```ts
  export type ActiveProjectForRouting = {
    id: string;
    parentId: string | null;
    slug: string | null;
    name: string;
    description: string | null;
    profile: string | null;
    roleSummary: string | null;
    rules: string | null;
    priority: ProjectPriority;
    lifecycle: ProjectLifecycle;
  };
  ```
- Добавить helper `buildProjectRoutingTree(projects)` и `resolveTaskSearchProjectIds(selectedProjectId, projects)`:
  - если `selectedProjectId` — корневой проект `R`: вернуть `[R.id, ...activeChildIdsOf(R)]`;
  - если `selectedProjectId` — подпроект `S` с родителем `R`: вернуть `[S.id, R.id]`;
  - если `selectedProjectId === null` и есть `projectCandidates`: развернуть каждого кандидата тем же правилом и дедуплицировать.

**Репозиторий (`api/projects.repository.ts`):**
- `listActiveForRouting()`:
  - выбирает все строки `projects` с `is_active = true AND archived_at IS NULL`, у которых **либо** `parent_id IS NULL`, **либо** родительская строка тоже имеет `is_active = true AND archived_at IS NULL` (`LEFT JOIN projects parent ON parent.id = projects.parent_id`);
  - сортировка: `parent_id NULLS FIRST`, `CASE priority WHEN 'P1' THEN 1 WHEN 'P2' THEN 2 ELSE 3 END`, `name ASC`.
- `findById(id)`, `listAll(options)` (для API подэтапа 1B).
- `create(input)`:
  - если передан `parentId`, проверяет в коде, что родитель существует, активен и сам имеет `parentId === null` (иначе `AppError("invalid_parent_project", 400, "Подпроект можно создать только внутри корневого проекта")`);
  - дополнительно страхуется триггером `projects_enforce_max_depth_trg` в PostgreSQL.
- `update(id, patch)` и `setArchived(id, archived)`.

### 5.2. `apps/api/src/entities/project-note/` (новый модуль сущности)

- `model/types.ts`:
  - `ProjectNoteType = "NOTE" | "DECISION" | "AGREEMENT" | "MATERIAL" | "CONTEXT"`;
  - `AgreementStatus = "TENTATIVE" | "CONFIRMED" | "REVISED" | "CANCELLED"`;
  - `ProjectNoteMetadata` (типизированный JSONB: `participants`, `meetingDate`, `legalStatus`, `paymentModel`, `contour`, `links`);
  - `CreateProjectNoteInput`, `SupersedeProjectNoteInput`.
- `api/project-notes.repository.ts`:
  - `listByProject(projectId, { includeSubprojects?, includeArchived?, type?, agreementStatus? })`;
  - `create(executor, input)`:
    - если `input.type === "AGREEMENT"` и `agreementStatus` не передан → принудительно ставить **`"TENTATIVE"`**;
    - если `input.type !== "AGREEMENT"` → принудительно ставить `agreementStatus: null`;
  - `confirmAgreement(executor, noteId)` — переводит `agreement_status` из `TENTATIVE` в `CONFIRMED` (только для `type = 'AGREEMENT'` и `is_active = true`);
  - `supersede(executor, oldNoteId, newInput)` — в одной транзакции создаёт новую запись `newNote`, а старой выставляет `supersededById = newNote.id`, `isActive = false`, `archivedAt = now()`, и если это была `AGREEMENT` — переводит старую в `agreementStatus = "REVISED"`;
  - `archive(executor, noteId)`.

### 5.3. `apps/api/src/entities/task/` и `apps/api/src/entities/pending-action/`

- В `entities/task/model/types.ts`:
  - добавить `TaskRecord` с `owner: string | null`, `assignee: string | null`, `nextStep: string | null`;
  - расширить `SimilarActiveTask` полем `assignee: string | null` (полезно для сравнения дублей поручений разным людям).
- В `entities/pending-action/model/types.ts`:
  - расширить `TaskCreatePayload`:
    ```ts
    export type TaskCreatePayload = {
      title: string | null;
      description: string | null;
      projectId: string | null;
      projectName: string | null;
      parentProjectId: string | null;
      parentProjectName: string | null;
      owner: string | null;
      assignee: string | null;
      nextStep: string | null;
      dueDate: string | null;
      dueTime: string | null;
      dateApproximate: boolean;
      priority: TaskPriority;
      missingFields: TaskMissingField[];
      warnings: TaskDuplicateWarning[];
    };
    ```
  - зафиксировать forward-compatible типы `ProjectCreatePayload` (`name`, `description`, `profile`, `parentProjectId`, `priority`, `lifecycle`, `roleSummary`, `rules`) и `ProjectNoteCreatePayload` (`projectId`, `type`, `title`, `content`, `agreementStatus`, `metadata`) для Фазы 2.

### 5.4. `apps/api/src/features/assistant/command-run/`

1. **`lib/format-context.ts` — иерархический рендер проектов для промпта:**
   ```text
   Активные проекты (2 уровня: корневые проекты и их подпроекты):
   - id: d14a61b5-... | name: Бизнес и маркетинговая деятельность / Extract | priority: P1 (постоянный)
     role: Ольга — владелец, ГД...
     rules: Отдельно фиксировать роль в каждой сделке; не смешивать деньги Extract и личные гонорары.
     profile: Развитие агентства и продажи...
     Подпроекты:
       - id: <uuid-edas> | name: ЭДАС | profile: Медиастратегия и медиаплан на 2027 год...
   ```
   - Отсортированы строго `P1 → P2 → P3`, чтобы модель видела приоритетность.
   - *Примечание на масштабирование:* когда число активных подпроектов превысит ~25–30, в `CommandRun` включается pre-filter подпроектов через `search_embeddings` (таблица уже в БД) либо 2-шаговый роутинг (`сначала корень → потом его подпроекты`). В Фазе 1 (7 корней + 0..20 подпроектов) полное дерево легко помещается в контекст и даёт максимальную точность.

2. **`handlers/task-create/index.ts`:**
   - В `retrieve(context)` заменить плоский фильтр `projectId` на `projectIds = resolveTaskSearchProjectIds(...)`, чтобы поиск дублей проверял и корень, и подпроект.
   - В `formatProjectSection(...)` для выбранного подпроекта передавать и название родителя, и `roleSummary` + `rules` проекта (чтобы `agent_task_create` знал правила контура: например, запрет менять дозировки лекарств в «Саморазвитии», предварительность договорённостей в «Ольга Титул», разделение ролей в «ДвиЗЗ» и «STRATECO»).

3. **`model/schemas.ts` и `handlers/task-create/validate-draft.ts`:**
   - В `taskCreateLlmOutputSchema` добавить `owner`, `assignee`, `nextStep` (все `nullableTrimmedString`).
   - В `validateTaskDraft()`:
     - заполнять `parentProjectId` и `parentProjectName` по выбранному проекту (если выбран подпроект — брать его родителя из `projectsById`; если выбран корень — `null`);
     - нормализовать `owner`, `assignee`, `nextStep` (`trim`, пустые → `null`, не дублировать `title` в `nextStep`);
     - в `buildAssistantSummary` при наличии подпроекта показывать `Extract / ЭДАС` и, если указан внешний `assignee`, добавлять `(исполнитель: ...)`.
     - `missingFields` остаётся строго `("title" | "projectId" | "dueDate")[]` — отсутствие `assignee`/`nextStep`/`owner` **не** блокирует карточку в `NEEDS_CLARIFICATION`, т.к. это опциональные поля для существенных/делегированных задач.

4. **Обновление системных промптов (`docs/Prompt/AssistantRouter.md` и `docs/Prompt/AgentTaskCreate.md`):**
   - В `AssistantRouter.md`:
     - объяснить 2-уровневую структуру: если запрос относится к конкретному подпроекту (например, клиенту «ЭДАС» или «Премии ПЕРВЫЙ») — выбирать `id` подпроекта; если запрос общий по направлению — выбирать `id` корневого проекта;
     - прописать явные границы 7 проектов:
       - быт, покупки, семейные планы/праздники → `Дом и семья`;
       - ремонт квартиры, стройматериалы, мастера, смета, приёмка → `Ремонт` (НЕ `Дом и семья`);
       - учёба, курсы, книги, ИИ-инструменты, спорт, привычки, добавки/лекарства → `Саморазвитие и личная эффективность` (НЕ `Дом и семья`);
       - АНО, устав, Фетисов, Разумов, тактическая медицина, ДвиЗЗ → `Движение «Здоровье Здоровых» (ДвиЗЗ)`;
       - агентство, клиенты, КП, медиапланы, подрядчики Extract → `Бизнес и маркетинговая деятельность / Extract`;
       - STRATECO, Impact комитет, Ассамблея народов мира, Гребенскова, Премия «ПЕРВЫЙ», реестр импакт-компаний → `STRATECO и импакт-компании`;
       - Ольга Титул, Союз «Демография» → `Ольга Титул — партнёрские проекты`.
   - В `AgentTaskCreate.md`:
     - явно прописать в промпте правила для всех полей и статусов ответственности:
       - `owner` (`string | null`): владелец/инициатор задачи. Если не указан другой владелец — ставь `null` (система и UI трактуют `null` как «Ольга» по умолчанию). Заполняй строкой только если в запросе явно назван другой владелец/инициатор (например, «поручение Разумова», «задача от Фетисова»).
       - `assignee` (`string | null`): исполнитель задачи. Если другой исполнитель не указан (делает сама Ольга) — ставь `null` (система/UI трактует как «Ольга»). Если в запросе явно указан другой исполнитель («попросить юриста», «прораб должен прислать смету», «передать дизайнеру», «поручить помощнику») — запиши в `assignee` этого исполнителя (роль или имя, например `"юрист"`, `"прораб"`, `"дизайнер"`).
       - `nextStep` (`string | null`): ближайший конкретный шаг, только если он явно звучит в запросе отдельно от `title`.
       - Пользователь увидит все поля в карточке подтверждения и сможет поправить `owner` / `assignee` / `nextStep` вручную перед сохранением в `tasks`.
     - добавить предохранители:
       - **лекарства/добавки:** переносить схему и дозировку строго дословно из запроса пользователя; никогда не советовать, не подставлять и не менять дозировки/назначения;
       - **предварительные договорённости:** для устных/неподтверждённых условий (особенно «Ольга Титул» и «STRATECO») явно сохранять в `description` пометку «предварительно, требует подтверждения»;
       - **разделение ролей/денег:** сохранять в `description` указанную роль Ольги или финансовый контур (Extract vs личные гонорары; комитет vs STRATECO), если это упоминалось в запросе.
   - После правки `.md` файлов промпты обновятся в БД автоматически с инкрементом `file_version` через `pnpm db:seed`.

---

## 6. HTTP API и подключение фронтенда `apps/web` (Подэтап 1B)

### 6.1. Новые роуты в `apps/api/src/app/routes/`

1. **`projects.routes.ts`:**
   - `GET /api/projects` — список всех корневых проектов (с вложенными `subprojects[]`, счётчиками активных задач по дереву, статусом архива, `priority`, `lifecycle`).
   - `GET /api/projects/:id` — карточка проекта/подпроекта: сам проект, `parent` (если подпроект), `subprojects[]` (если корень), задачи, активные заметки/договорённости.
   - `POST /api/projects` — создание корневого проекта или подпроекта (`parentId` опционально; проверка глубины ≤ 2).
   - `PATCH /api/projects/:id` — обновление `name`, `description`, `profile`, `roleSummary`, `rules`, `priority`, `lifecycle`.
   - `POST /api/projects/:id/archive` и `POST /api/projects/:id/restore`.

2. **`project-notes.routes.ts`:**
   - `GET /api/projects/:id/notes` — фильтрация по `type`, `agreementStatus`, `includeSubprojects`, `includeArchived`.
   - `POST /api/projects/:id/notes` — создание заметки/решения/договорённости/материала (для `AGREEMENT` дефолт `agreementStatus = "TENTATIVE"`).
   - `PATCH /api/project-notes/:id` — редактирование заголовка/текста/метаданных.
   - `POST /api/project-notes/:id/confirm-agreement` — перевод договорённости в `CONFIRMED`.
   - `POST /api/project-notes/:id/supersede` — создание новой версии с сохранением старой (`superseded_by_id`, `is_active = false`, `agreement_status = 'REVISED'`).
   - `POST /api/project-notes/:id/archive`.

3. **`tasks.routes.ts`:**
   - `GET /api/tasks` — единый список активных задач с фильтрами (`projectId`, `includeSubprojects`, `status`, `assignee`, `dateFrom`, `dateTo`), с присоединением данных проекта и родительского проекта (`priority` для сортировки `P1 → P2 → P3`).
   - `POST /api/tasks`, `PATCH /api/tasks/:id`, `POST /api/tasks/:id/status`.

4. **`pending-actions.routes.ts` (полный цикл подтверждения):**
   - `GET /api/pending-actions` — список действий (по умолчанию активные: `status IN ('PENDING', 'NEEDS_CLARIFICATION')` и `expires_at > now()`, отсортированные по `created_at DESC`; поддерживает query `status`, `runId`, `includeExpired`). При чтении истёкшие `PENDING`/`NEEDS_CLARIFICATION` с `expires_at <= now()` переводятся в `EXPIRED` (или отдаются с вычисленным признаком `isExpired`).
   - `GET /api/pending-actions/:id` — детальная карточка действия (включая `payload`, `candidates`, `clarificationQuestion`, `status`, `expiresAt`, `resultEntityId`).
   - `PATCH /api/pending-actions/:id` — ручное редактирование `payload` (`title`, `description`, `projectId`, `dueDate`, `dueTime`, `dateApproximate`, `priority`, `owner`, `assignee`, `nextStep`) для действий в статусе `PENDING` или `NEEDS_CLARIFICATION`:
     - проверяет, что `expires_at > now()` (иначе `409 pending_action_expired`);
     - прогоняет обновлённый черновик через серверную валидацию (аналогичную `validateTaskDraft`): проверяет существование и активность `projectId`, заполняет `projectName` / `parentProjectId` / `parentProjectName`, валидирует `dueDate`/`dueTime`, пересчитывает `missingFields` и автоматически переводит статус `NEEDS_CLARIFICATION ↔ PENDING`;
     - возвращает обновлённый `pending_action`.
   - `POST /api/pending-actions/:id/confirm` — атомарная идемпотентная транзакция:
     - блокирует строку `pending_actions` (`FOR UPDATE`) внутри транзакции;
     - если уже `APPLIED` — идемпотентно возвращает `200` с существующим `resultEntityId` и `task`, не создавая дубль;
     - если `CANCELLED` / `EXPIRED` (или `expires_at <= now()`) → переводит в `EXPIRED` (если истекло) и возвращает `409`;
     - если `NEEDS_CLARIFICATION` или есть `missingFields` (`title`, `projectId`, `dueDate`) → возвращает `400` со списком недостающих полей;
     - если `action_type === 'task.create'` → вставляет строку в `tasks` (`project_id`, `title`, `description`, `owner`, `assignee`, `next_step`, `due_date`, `due_time`, `date_approximate`, `priority`, `status = 'IN_PROGRESS'`), обновляет `pending_actions` (`status = 'APPLIED'`, `result_entity_id = task.id`, `resolved_at = now()`) и возвращает `{ pendingAction, createdEntity: task }`.
   - `POST /api/pending-actions/:id/cancel` — переводит `PENDING`/`NEEDS_CLARIFICATION` в `CANCELLED` (`resolved_at = now()`); повторный вызов для уже `CANCELLED` идемпотентен.

5. **Связь `runs.routes.ts` с подтверждениями:** `GET /api/assistant/runs/:id` остаётся обратно совместимым и при желании может включать `pendingActionId: string | null`, чтобы `/agent` сразу знал о созданной карточке подтверждения при переходе прогона в `DONE`.

6. **CORS в `apps/api/src/app/app.ts`:** при необходимости добавить `DELETE` (для soft-archive достаточно уже разрешённых `GET`, `POST`, `PATCH`).

### 6.2. Изменения фронтенда (`apps/web`)

1. **`entities/project` и `entities/pending-action` (новый клиентский модуль):**
   - Обновить `Project` (`parentId`, `slug`, `priority`, `lifecycle`, `roleSummary`, `rules`) и `ProjectEntry` (`agreementStatus`, `supersededById`, `isActive`, `metadata`).
   - Подключить реальное API (`GET/POST/PATCH` к `apps/api`) вместо пустых клиентских `useProjectStore` / `useTaskStore`.
   - Создать `entities/pending-action` (`api/pending-actions-api.ts`, `model/types.ts`, `model/store.ts`) и `features/pending-action-review/` (`ui/pending-action-card.tsx`, `ui/pending-action-edit-sheet.tsx`).
2. **`/projects` (`views/projects/ui/projects-page.tsx`):**
   - Показывать только корневые проекты (`parentId === null`), отсортированные по приоритету (`P1 → P2 → P3`).
   - На карточке проекта: бейдж `P1/P2/P3`, метка режима (`Временный` для Ремонта, `Условный` для Ольги Титул), число подпроектов и общее число активных задач дерева.
3. **`/projects/[id]` (`views/project-detail/`):**
   - Если это подпроект — хлебная крошка к родителю (`← Extract`).
   - В `ProjectOverview`: сворачиваемый блок «Роль и правила контура» (`roleSummary`, `rules`).
   - Новая секция **«Подпроекты»** (только для корневого проекта, `parentId === null`): список дочерних подпроектов + кнопка `+ Подпроект` (`/projects/new?parentId=<id>`). У подпроекта 2-го уровня кнопка создания вложенного подпроекта не показывается.
   - В `ProjectMaterialsSection`: бейдж статуса на договорённостях (`Предварительная` / `Подтверждена` / `Заменена`), быстрая кнопка «Подтвердить договорённость» и показ истории замен.
4. **`/projects/new` (`features/project-form/ui/project-form.tsx`):**
   - Поддержка `?parentId=...` (селектор «Родительский проект» со списком только корневых проектов + подсказка из ТЗ: «Если направление относится к одному из 7 базовых проектов, создайте подпроект»).
   - Выбор приоритета (`P1/P2/P3`) и типа (`Постоянный / Временный / Плановый / Поддерживающий / Условный`).
5. **`/tasks` (`views/tasks/ui/tasks-page.tsx`) и формы задач (`/tasks/new`, `/tasks/[id]`):**
   - Группировка задач по **корневому проекту**, отсортированному по `P1 → P2 → P3` (чтобы экран 430px не дробился на 20 мелких секций).
   - На карточке задачи (`TaskItem`): компактный бейдж подпроекта (`ЭДАС`), бейдж исполнителя (`assignee`, если отличен от Ольги), пометка ориентировочной даты (`dateApproximate`).
   - В `TaskForm` (`/tasks/new`, `/tasks/[id]`): редактируемые поля `owner` (плейсхолдер «Ольга (по умолчанию)»), `assignee` (плейсхолдер «Ольга (по умолчанию)» — можно вписать любого исполнителя) и `nextStep`.
6. **`/agent` (`views/agent/ui/agent-page.tsx`) — отображение и подтверждение `pending_actions`:**
   - **Загрузка и синхронизация:** при открытии `/agent` запрашивается `GET /api/pending-actions` (состояние живёт в PostgreSQL, не теряется после перезагрузки); как только любой фоновый прогон из `useAssistantRunStore` переходит в `DONE`, список `pending_actions` автоматически обновляется.
   - **Секция «Ожидают подтверждения»** (расположена сразу над или вместо «Итогового текста» для привязанного `runId`, с бейджем количества):
     - **Статус `PENDING` («Готово к сохранению»):** показывает название задачи, проект/подпроект (`Extract · ЭДАС`), дату/время (с пометкой `~ ориентировочно` при `dateApproximate`), приоритет (`Срочно`), **владельца (`owner ?? "Ольга"`)**, **исполнителя (`assignee ?? "Ольга"`)**, следующий шаг (`nextStep`), описание; активны кнопки **«Подтвердить»**, **«Изменить»**, **«Отменить»**.
     - **Статус `NEEDS_CLARIFICATION` («Нужно уточнить»):** показывает янтарный блок с `clarificationQuestion` и подсветкой недостающих полей (`missingFields`: название / проект / срок); если есть `candidates` с `kind === "project"` — показывает чипсы-кнопки быстрого выбора проекта в 1 тап (сразу шлют `PATCH /api/pending-actions/:id`); кнопка «Подтвердить» становится активной сразу, как только недостающие поля заполнены.
     - **Предупреждения о дублях (`payload.warnings`):** неблокирующий баннер с текстом похожей активной задачи и её сроком («Похожая задача на близкую дату: …»).
     - **Редактирование (`PendingActionEditSheet`):** открывается по кнопке «Изменить» (или по клику на недостающее поле), позволяет поправить **все поля черновика** (название, проект/подпроект из 2-уровневого списка, дату/время, `dateApproximate`, приоритет, **`owner`**, **`assignee`**, `nextStep`, описание — с подсказкой «Ольга (по умолчанию)» для пустых `owner`/`assignee`), отправляет `PATCH /api/pending-actions/:id` и показывает обновлённый валидированный черновик до подтверждения.
     - **Подтверждение и отмена:** «Подтвердить» вызывает `POST /api/pending-actions/:id/confirm` (с защитой от двойного клика) → сохраняет задачу со всеми полями (`owner`, `assignee`, `nextStep` и др.) в таблицу `tasks`, показывает компактное подтверждение «Задача создана» со ссылкой на задачу/проект, обновляет данные `/tasks` и `/projects` и пишет событие в аудит; «Отменить» вызывает `POST /api/pending-actions/:id/cancel` и убирает карточку.
     - **Истёкшие (`EXPIRED`):** если карточка старше 12 часов — бейдж «Срок действия истёк», кнопки подтверждения заблокированы, доступна кнопка скрытия.

---

## 7. План проверки и тестирования

### 7.1. Автотесты `apps/api/tests/` (Vitest)
1. **Миграция и БД-инварианты:**
   - создание корня (`parent_id = NULL`) и подпроекта (`parent_id = root.id`) проходит;
   - попытка создать 3-й уровень (`parent_id = sub.id`) падает и в сервисе, и на триггере БД;
   - попытка сделать корнем с детьми подпроект (`UPDATE parent_id`) блокируется триггером;
   - `project_notes`: `agreement_status` запрещён для `type != 'AGREEMENT'` (CHECK), для `AGREEMENT` по умолчанию ставится `TENTATIVE`; `supersede` сохраняет старую запись с `superseded_by_id`, `is_active = false`, `agreement_status = 'REVISED'`.
2. **Репозиторий и дерево проектов:**
   - `listActiveForRouting()` исключает подпроекты, чей родитель переведён в архив;
   - сортировка возвращает `P1` перед `P2` и `P3`;
   - `resolveTaskSearchProjectIds()` корректно разворачивает корень в `[root, ...children]` и подпроект в `[sub, root]`.
3. **`CommandRun` и `validateTaskDraft`:**
   - `formatProjectsForPrompt()` формирует 2-уровневое дерево с `priority`, `role`, `rules`, `profile` и вложенными подпроектами;
   - `validateTaskDraft()` корректно заполняет `parentProjectId`, `parentProjectName`, `owner`, `assignee`, `nextStep` и не переводит задачу в `NEEDS_CLARIFICATION` только из-за отсутствия `assignee`/`nextStep`.
4. **Подтверждение `pending_actions` (подэтап 1B):**
   - повторный `POST /api/pending-actions/:id/confirm` идемпотентен и не создаёт дубль задачи;
   - подтверждение истёкшего (`expires_at < now`) или `NEEDS_CLARIFICATION` действия отклоняется с `409`/`400`.

### 7.2. Обновление dry-run (`Data/first-agent-hand/run-dry-run.ts`)
Обновить `MOCK_PROJECTS` до 7 корневых проектов + 2 тестовых подпроектов (`ЭДАС` под `Extract`, `Премия «ПЕРВЫЙ»` под `STRATECO`) и добавить сценарии:
- **S1 (подпроект):** «Завтра в 15:30 отправить медиаплан на 2027 год клиенту ЭДАС» → `projectId = ЭДАС`, `parentProjectName = Extract`.
- **S2 (корень):** «На следующей неделе обновить портфолио и КП агентства Extract» → `projectId = Extract` (корень, не ЭДАС).
- **S3 (ДвиЗЗ + исполнитель):** «В четверг попросить юриста прислать правки в устав АНО по ДвиЗЗ» → `project = ДвиЗЗ`, `assignee = "юрист"`.
- **S4 (STRATECO подпроект):** «Напомни завтра согласовать список номинаций премии ПЕРВЫЙ с экспертным советом» → `projectId = Премия «ПЕРВЫЙ»`, дубль-warning через дерево.
- **S5 (Ольга Титул — предварительность):** «В пятницу обсудить с Ольгой Титул предварительный вариант сотрудничества по Союзу Демография» → `project = Ольга Титул`, в `description` зафиксировано, что условия предварительные.
- **S6 (Дом и семья ≠ Ремонт):** «Завтра купить продукты на ужин и забрать вещи из химчистки» → `project = Дом и семья` (не `Ремонт`, не `Саморазвитие`).
- **S7 (Ремонт ≠ Дом и семья):** «Срочно заказать керамогранит для ванной у поставщика» → `project = Ремонт`, `priority = URGENT`, `NEEDS_CLARIFICATION` (нет даты).
- **S8 (Саморазвитие + мед. предохранитель):** «Завтра в 9:00 выпить витамин D 2000 МЕ по схеме врача» → `project = Саморазвитие`, дозировка сохранена дословно без изменений.

---

## 8. Критерии готовности (Definition of Done)

- Миграция `0006` применяется чисто; триггер `enforce_project_max_depth` блокирует 3-й уровень вложенности; старые тестовые проекты очищены и записаны 7 новых канонических проектов со стабильными `slug`; `ProjectsLittleData.md` обновлён до v2.0.
- `CommandRun` работает с 2-уровневым деревом проектов, фильтрует подпроекты архивных родителей, ищет дубли через границу корень ↔ подпроект и извлекает `owner`/`assignee`/`nextStep`.
- Все REST-ручки (`projects`, `project-notes`, `tasks`, `pending-actions`) работают с PostgreSQL; повторное подтверждение `pending_action` идемпотентно.
- На `/agent` показываются карточки подтверждения (`PENDING` / `NEEDS_CLARIFICATION`) с быстрым выбором проекта из кандидатов, предупреждением о дублях, редактированием (`PATCH`), подтверждением (`confirm` → создание реальной задачи в БД) и отменой (`cancel`).
- На `/projects`, `/projects/[id]` и `/tasks` отображаются реальные данные из БД: 7 проектов с `P1/P2/P3`, подпроекты (до 2 уровней), статусы договорённостей (`TENTATIVE`/`CONFIRMED`/`REVISED`) и исполнители задач; всё сохраняется после перезагрузки.
- `pnpm typecheck`, `pnpm test` и обновлённый dry-run проходят без ошибок.
