---

**Дата:** 30.12.2026
**Теги:** #features #projects #command-run #pending-actions #validation-run

---

# FirstHandleFeatureRefactoring — иерархия проектов (2 уровня), Notes/Tasks v2, подтверждение `pending_actions`, голосовой `ValidationRun` и базовый промпт обработчиков

## 1. Зачем

После запуска первого вертикального среза `CommandRun` (`routing → proposing → pending_actions`) система работала на плоском списке из 5 проектов без приоритетов, ролей, ограничений контура и вложенности; таблицы `project_notes` и `tasks` не поддерживали статусы договорённостей, историю версий заметок, владельца/исполнителя и следующий шаг. HTTP-маршруты для проектов, заметок, задач и подтверждения `pending_actions` отсутствовали, а экраны `apps/web` читали пустые in-memory Zustand-сторы.

Параллельно проявились две проблемы качества извлечения команд из речи:
1. Короткие голосовые реплики (≤ 100 символов) пропускали LLM-редактор `ValidationRun`, из-за чего фонетические ошибки STT (например, «завтракать» вместо «завтра») попадали в `CommandRun` без исправления.
2. Общие правила интерпретации разговорного времени («примерно в 3», «в 3 плюс-минус», русская 12-часовая дневная эвристика), дат и JSON-формата хранились внутри узкого промпта `agent_task_create`, а не в переиспользуемом слое для всех доменных обработчиков.

Фича переводит фундамент системы на 2-уровневую карту из 7 канонических проектов с приоритетами `P1/P2/P3`, жизненными циклами и правилами контура, вводит версионируемые записи `project_notes` и ответственность в `tasks` (`owner`, `assignee`, `next_step`), добавляет полный цикл REST API и интерактивное подтверждение `pending_actions` на `/agent`, подключает `apps/web` к PostgreSQL, ограничивает пропуск LLM в `ValidationRun` только текстовым вводом и выносит общие правила обработчиков в базовый промпт `agent_handlers_base`.

---

## 2. Где/что уже было

- **Схема БД и расширения (`apps/api/src/shared/db/schema/`):** таблицы `projects`, `tasks`, `reminders`, `project_notes`, `pending_actions`, `assistant_runs`, `assistant_context`, `search_embeddings`, расширения `pg_trgm` и `vector`, а также GIN-индексы FTS (`russian`) и trigram для `tasks` и `project_notes` уже существовали. Таблица `search_embeddings` уже ссылается на `projects.id`, поэтому автоматически поддерживает подпроекты без DDL-правок.
- **Пайплайн `AssistantRun` (`apps/api/src/features/assistant/assistant-run/`):** оркестратор `executeAssistantRun` уже запускал `prefetchCommandRunData()` параллельно с `runVoiceRun()` и атомарно финализировал прогон в `finalizeAssistantRun()` с записью `pending_actions` и пары записей `USER`/`ASSISTANT` в `assistant_context`.
- **Порог пропуска LLM в `ValidationRun`:** `SKIP_LLM_VALIDATION_MAX_CHARS = 100` и `runLlmRun()` (`reasoningEffort = "none"`) уже существовали; новая опция `skipLlmForShortCleanText` лишь сужает условие пропуска до `source === "text"`.
- **Механизм сидирования промптов (`apps/api/src/shared/db/seed.ts`):** `extractPromptFromMarkdown()` и `upsertPromptWithAutoVersion()` переиспользованы для `assistant_router`, `agent_handlers_base` и `agent_task_create`.
- **Fastify-приложение и UI-оболочка:** `apps/api/src/app/app.ts` уже содержал CORS для `GET`, `POST`, `PATCH`, обработчик `AppError` и роуты `/api/voice/*`, `/api/assistant/*`; в `apps/web` уже существовали компоненты `Sheet`, `Chip`, `SegmentedTabs`, `Card`, `useAssistantRunStore` и маршруты `/projects`, `/projects/[id]`, `/projects/new`, `/tasks`, `/tasks/new`, `/tasks/[id]`, `/agent`.

---

## 3. Архитектура

### Структура модулей

```
FirstHandleFeatureRefactoring
├── DB & Migration 0006
│   ├── projects                  — 2-уровневая иерархия (parent_id + trigger), slug, priority, lifecycle, role_summary, rules
│   ├── tasks                     — owner, assignee, next_step + tasks_assignee_idx
│   ├── project_notes             — agreement_status, superseded_by_id, is_active, archived_at, metadata (jsonb)
│   └── sync-projects-map.ts      — разовый --reset и идемпотентный upsert 7 канонических проектов
├── Domain Repositories (apps/api/src/entities)
│   ├── project                   — listActiveForRouting (скрывает детей архивных корней), дерево, CRUD, глубина ≤ 2
│   ├── project-note              — TENTATIVE-дефолт, confirmAgreement, транзакционный supersede, archive
│   ├── task                      — tree-aware FTS/trgm поиск, list с root priority, CRUD, setStatus
│   └── pending-action            — expireStale, list, updateDraft, cancel, атомарный идемпотентный confirm
├── Voice & Command Pipeline (apps/api/src/features/assistant)
│   ├── VoiceRun → ValidationRun  — skipLlmForShortCleanText только для source === "text"
│   ├── Prompts                   — agent_handlers_base + agent_task_create + assistant_router (v3)
│   └── CommandRun                — 2-уровневый промпт, tree-aware retrieval, owner/assignee/nextStep, revalidateManualTaskDraft
├── HTTP API (apps/api/src/app/routes)
│   ├── projects.routes.ts        — /api/projects (дерево, карточка, CRUD, archive/restore)
│   ├── project-notes.routes.ts   — /api/projects/:id/notes и /api/project-notes/:id/*
│   ├── tasks.routes.ts           — /api/tasks (фильтры, CRUD, status)
│   ├── pending-actions.routes.ts — /api/pending-actions (list, get, PATCH, confirm, cancel)
│   └── transcript-history.ts     — добавление pendingActionId в GET /api/assistant/runs/:id
└── Web Integration (apps/web/src)
    ├── shared/api/http.ts        — общий JSON-клиент apiRequest с ApiClientError
    ├── entities/{project,task,pending-action} — API-клиенты + Zustand-сторы вместо пустых моков
    ├── features/pending-action-review         — PendingActionCard и PendingActionEditSheet
    └── views/{projects,project-detail,tasks,agent} — иерархия P1–P3, договорённости, исполнители, подтверждения
```

### Ответственность и контракты модулей

| Модуль / функция | Ответственность | Принимает → возвращает | Взаимодействия |
|---|---|---|---|
| `syncProjectsMap` | Сброс тестовых данных (`--reset`) или идемпотентное обновление 7 корневых проектов по `slug` | `{ reset?: boolean }` → `SyncProjectsResult` | Выполняет транзакцию над `projects`, `tasks`, `project_notes`, `reminders`, `search_embeddings`, `pending_actions` |
| `projectsRepository` | Иерархическая выборка активных проектов и CRUD с проверкой глубины ≤ 2 | `CreateProjectInput` / `UpdateProjectInput` → `ProjectRecord` | Использует `LEFT JOIN` на `parent_project`; страхуется триггером `projects_enforce_max_depth_trg` |
| `projectNotesRepository` | Управление заметками, подтверждением договорённостей и историей замен | `CreateProjectNoteInput` / `SupersedeProjectNoteInput` → `ProjectNoteRecord` | Транзакционно создаёт новую запись и связывает старую через `superseded_by_id` |
| `tasksRepository` | Tree-aware поиск похожих задач и CRUD с присоединением приоритета корня | `FindSimilarTasksInput` / `ListTasksFilter` → `SimilarActiveTask[]` / `TaskWithProjectRecord[]` | `COALESCE(parent.priority, projects.priority)` для сортировки `P1 → P2 → P3` |
| `pendingActionsRepository` | Жизненный цикл черновиков действий и атомарное создание задачи | `id` → `ConfirmPendingActionResult` / `PendingActionRecord` | `SELECT ... FOR UPDATE` при `confirm()`, создаёт запись в `tasks` и переводит статус в `APPLIED` |
| `runVoiceRun` / `runValidationRun` | Маршрутизация коротких текстов в обход LLM только для `source === "text"` | `VoiceRunInput` → `VoiceRunResult` | Передаёт `{ skipLlmForShortCleanText: input.source === "text" }` |
| `prefetchCommandRunData` | Параллельный префетч read-only данных во время STT/ValidationRun | `{ assistantId, contextTtlMinutes }` → `CommandRunPrefetchedData` | Включает `agent_handlers_base` вместе с `assistant_router` и `agent_task_create` |
| `buildProjectRoutingTree` / `resolveTaskSearchProjectIds` | Сборка 2-уровневого дерева `P1 → P2 → P3` и расширение области поиска дублей | `ActiveProjectForRouting[]` → `ProjectRoutingNode[]` / `string[]` | Корень → `[root, ...children]`; подпроект → `[sub, root]` |
| `formatProjectsForPrompt` | Рендер 2-уровневого дерева с `priority`, `lifecycle`, `role`, `rules`, `profile` | `ActiveProjectForRouting[]` → `string` | Вызывается из `runRouter()` |
| `validateTaskDraft` / `revalidateManualTaskDraft` | Валидация LLM-черновика и ручных правок `PATCH /api/pending-actions/:id` | черновик + проекты → `{ payload, status, clarificationQuestion, candidates }` | Вычисляет `parentProjectId`/`parentProjectName`, `missingFields` и переводит `NEEDS_CLARIFICATION ↔ PENDING` |

### Жизненные циклы статусов

```text
project_notes (type = 'AGREEMENT'):
  create() ──► TENTATIVE ──confirmAgreement()──► CONFIRMED
                  │                                 │
                  └──────── supersede() ────────────┴──► REVISED (is_active = false, superseded_by_id = new.id)

pending_actions:
  CommandRun ──► NEEDS_CLARIFICATION ◄──PATCH (missingFields)──► PENDING
                        │                                           │
                        ├── cancel() ──► CANCELLED ◄── cancel() ────┤
                        ├── expires_at <= now() ──► EXPIRED ◄───────┤
                        └────────────────────────── confirm() ──► APPLIED (result_entity_id = task.id)
```

---

## 4. Реализация

### 4.1. Схема БД, триггер глубины и миграция `0006`

Миграция `apps/api/drizzle/0006_project_hierarchy_and_notes_v2.sql` (зарегистрирована в `apps/api/drizzle/meta/_journal.json`) и Drizzle-схема `apps/api/src/shared/db/schema/projects.ts` вводят три enum-а:

- `project_priority`: `'P1' | 'P2' | 'P3'` (default `'P2'`).
- `project_lifecycle`: `'PERMANENT' | 'TEMPORARY' | 'PLANNED' | 'SUPPORTING' | 'EXPLORATORY'` (default `'PERMANENT'`).
- `agreement_status`: `'TENTATIVE' | 'CONFIRMED' | 'REVISED' | 'CANCELLED'`.

Основные изменения таблиц:

| Таблица | Новые колонки | Ограничения и индексы |
|---|---|---|
| `projects` | `parent_id`, `slug`, `priority`, `lifecycle`, `role_summary`, `rules` | Self-FK `ON DELETE RESTRICT`, `CHECK (parent_id IS NULL OR parent_id <> id)`, `projects_parent_id_idx`, `projects_priority_active_idx`, частичный уникальный `projects_slug_unique_idx` (`WHERE slug IS NOT NULL`), триггер `projects_enforce_max_depth_trg` |
| `tasks` | `owner`, `assignee`, `next_step` | Частичный индекс `tasks_assignee_idx` (`WHERE assignee IS NOT NULL AND is_active = true`) |
| `project_notes` | `agreement_status`, `superseded_by_id`, `is_active` (default `true`), `archived_at`, `metadata` (`jsonb`) | Self-FK `ON DELETE SET NULL`, `CHECK (type = 'AGREEMENT' OR agreement_status IS NULL)`, `CHECK (superseded_by_id IS NULL OR superseded_by_id <> id)`, `project_notes_active_idx`, `project_notes_type_status_idx`, `project_notes_superseded_by_idx` |

В миграции выполнен бэкфилл: существующим строкам `project_notes` с `type = 'AGREEMENT'` и `agreement_status IS NULL` проставляется `'TENTATIVE'`.

Инвариант глубины ≤ 2 защищён на уровне PostgreSQL триггером `BEFORE INSERT OR UPDATE OF "parent_id"`:

`apps/api/drizzle/0006_project_hierarchy_and_notes_v2.sql`
```sql
CREATE OR REPLACE FUNCTION "public"."enforce_project_max_depth"()
RETURNS trigger AS $$
DECLARE
  parent_parent_id uuid;
  has_children boolean;
BEGIN
  IF NEW.parent_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.parent_id = NEW.id THEN
    RAISE EXCEPTION 'Project cannot be its own parent (id=%)', NEW.id;
  END IF;

  SELECT p.parent_id INTO parent_parent_id
  FROM "public"."projects" p WHERE p.id = NEW.parent_id;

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
```

Типизация self-FK в `apps/api/src/shared/db/schema/projects.ts` использует `(): AnyPgColumn => projects.id` и `(): AnyPgColumn => projectNotes.id`.

### 4.2. Синхронизация 7 канонических проектов

Скрипт `apps/api/src/scripts/sync-projects-map.ts` (команда `pnpm db:sync-projects`) содержит массив `CANONICAL_PROJECTS`:

| `slug` | Название | `priority` / `lifecycle` |
|---|---|---|
| `dvizz` | Движение «Здоровье Здоровых» (ДвиЗЗ) | `P1` / `PERMANENT` |
| `extract` | Бизнес и маркетинговая деятельность / Extract | `P1` / `PERMANENT` |
| `repair` | Ремонт | `P1` / `TEMPORARY` |
| `strateco-impact` | STRATECO и импакт-компании | `P2` / `PLANNED` |
| `home-family` | Дом и семья | `P2` / `SUPPORTING` |
| `self-development` | Саморазвитие и личная эффективность | `P2` / `SUPPORTING` |
| `olga-titul` | Ольга Титул — партнёрские проекты | `P3` / `EXPLORATORY` |

- При запуске с `--reset` в одной транзакции удаляются `search_embeddings`, `reminders`, `tasks`, `project_notes`, затем подпроекты (`parent_id IS NOT NULL`), затем корни (порядок обязателен из-за `ON DELETE RESTRICT`), а открытые `pending_actions` (`PENDING`, `NEEDS_CLARIFICATION`) переводятся в `EXPIRED`. После этого вставляются 7 корневых проектов со свежими UUID.
- В штатном режиме (без `--reset`) выполняется `INSERT ... ON CONFLICT (slug) WHERE slug IS NOT NULL DO UPDATE`, что обновляет метаданные 7 базовых проектов, не затрагивая пользовательские подпроекты, задачи и заметки.

### 4.3. Доменные репозитории

**`projectsRepository` (`apps/api/src/entities/project/api/projects.repository.ts`)**

- `listActiveForRouting()` делает `LEFT JOIN` родительской строки `parent_project` и возвращает проекты, у которых `is_active = true AND archived_at IS NULL`, причём либо `parent_id IS NULL`, либо родитель тоже активен и не архивирован. Сортировка: корни раньше подпроектов, `P1 → P2 → P3`, далее `name ASC`.
- При архивации корня `setArchived(id, true)` дочерние строки не перезаписываются: они скрываются фильтрацией в `listActiveForRouting()` и `tasksRepository.list()`, а при восстановлении корня возвращаются в прежнее состояние (индивидуально архивированные подпроекты остаются архивными).
- `create(input)` до `INSERT` проверяет, что `parentId` (если указан) существует, активен и сам имеет `parentId === null`; иначе бросает `AppError` (`parent_project_not_found` 404 или `invalid_parent_project` 400).

**`projectNotesRepository` (`apps/api/src/entities/project-note/api/project-notes.repository.ts`)**

- `create(executor, input)` принудительно выставляет `agreementStatus = "TENTATIVE"` для `type === "AGREEMENT"`, если статус не передан, и `null` для всех остальных типов.
- `confirmAgreement(executor, noteId)` разрешает переход в `CONFIRMED` только для активной записи типа `AGREEMENT` не в статусах `CANCELLED`/`REVISED`; для уже `CONFIRMED` идемпотентно возвращает запись.
- `supersede(oldNoteId, newInput)` в одной транзакции создаёт `newNote` (наследуя `projectId`, `runId`, `type` и при необходимости `metadata`), а старой записи проставляет `supersededById = newNote.id`, `isActive = false`, `archivedAt = now()` и для `AGREEMENT` меняет статус на `REVISED`.

**`tasksRepository` (`apps/api/src/entities/task/api/tasks.repository.ts`)**

- `findSimilarActiveTasks(input)` возвращает `assignee` вместе с `id`, `projectId`, `title`, `dueDate`, `dueTime`, `status`, `score`; фильтр по дереву передаётся через `projectIds` (приоритетнее одиночного `projectId`).
- `list(filter)` присоединяет `projects` и `LEFT JOIN parent_project`, по умолчанию скрывает задачи архивных проектов и подпроектов архивных родителей и сортирует по `COALESCE(parent.priority, projects.priority)` (`P1 → P2 → P3`), затем по `dueDate`/`dueTime` (`NULLS LAST`) и `createdAt DESC`.
- `normalizeDbTime()` нормализует PostgreSQL `time` (`HH:mm:ss`) к `HH:mm`.

**`pendingActionsRepository` (`apps/api/src/entities/pending-action/api/pending-actions.repository.ts`)**

- `expireStale(assistantId, now)` переводит `PENDING` и `NEEDS_CLARIFICATION` с `expires_at <= now()` в `EXPIRED`. Вызывается автоматически при чтении списка в `list()`.
- `confirm(id, now)` выполняет транзакцию с пессимистической блокировкой строки (`SELECT ... FROM pending_actions WHERE id = $1 FOR UPDATE`):

```ts
// apps/api/src/entities/pending-action/api/pending-actions.repository.ts
const [locked] = await tx
  .select()
  .from(pendingActions)
  .where(eq(pendingActions.id, id))
  .for("update");
if (!locked) return { kind: "not_found" as const };
if (locked.status === "APPLIED") {
  /* читает существующую задачу по locked.resultEntityId и возвращает alreadyApplied: true */
}
if (locked.status === "CANCELLED") return { kind: "cancelled" as const };
if (locked.status === "EXPIRED" || locked.expiresAt.getTime() <= now.getTime()) {
  /* переводит статус в EXPIRED при необходимости */
  return { kind: "expired" as const };
}
/* проверяет actionType === 'task.create', missingFields и активность проекта/родителя */
const createdTask = await tasksRepository.create(tx, { /* owner, assignee, nextStep, ... */ });
await tx.update(pendingActions)
  .set({ status: "APPLIED", resultEntityId: createdTask.id, resolvedAt: now, updatedAt: now })
  .where(eq(pendingActions.id, id));
```

Повторный вызов `confirm()` для уже `APPLIED` записи возвращает существующий `createdEntity` без создания дубликата в `tasks`.

### 4.4. Пропуск LLM в `ValidationRun` только для текста

В `ValidationRunOptions` (`apps/api/src/features/assistant/voice-input/validation-run/types.ts`) добавлен флаг `skipLlmForShortCleanText?: boolean`.

```ts
// apps/api/src/features/assistant/voice-input/voice-run/index.ts
const validationRun = await runValidationRun(rawText, input.deps, {
  skipLlmForShortCleanText: input.source === "text",
});
```

```ts
// apps/api/src/features/assistant/voice-input/validation-run/index.ts
if (
  options.skipLlmForShortCleanText === true &&
  autofix.validation.ok &&
  autofix.text.length <= SKIP_LLM_VALIDATION_MAX_CHARS
) {
  return resultWithSteps(
    finalizeTranscript({ /* llmDiff: null, promptVersion: null, costs: {} */ }),
    { cleaner, autofix, llmRun: null, diffApply: null },
  );
}
```

- Для `source === "text"` короткие (≤ 100 символов) и прошедшие `autofix` строки обходят LLM-редактор.
- Для `source === "voice"` быстрый LLM `ValidationRun` (без reasoning) выполняется всегда, чтобы исправлять фонетические искажения STT (например, «завтракать» → «завтра»).
- В `runValidationRun` флаг по умолчанию отсутствует (`false`), поэтому прямые вызовы без опции также проходят через LLM.

### 4.5. Базовый промпт `agent_handlers_base` и обновление промптов

Создан `docs/Prompt/AgentHandlersBase.md` (засеян в таблицу `prompts` как `agent_handlers_base` v1) и зарегистрирован в `apps/api/src/shared/db/seed.ts` и `COMMAND_PROMPT_NAMES.handlersBase` (`apps/api/src/features/assistant/command-run/model/config.ts`). Он фиксирует общие правила для всех доменных обработчиков:

- работа с разговорной речью после STT и запрет додумывать отсутствующие сущности;
- строгий возврат одного JSON-объекта без markdown и служебные enum-значения в нижнем регистре;
- разрешение дат (`dueDate`) по 14-дневному мини-календарю (`dateApproximate: false` для точных/дней недели, `true` для смазанных сроков, `null` при отсутствии даты);
- обязательное извлечение разговорного времени (`dueTime`, включая «примерно в 3», «около 3», «в 3 плюс-минус», «часов в 5», «где-то в 10») с русской 12-часовой эвристикой делового дня: `1–7` без пометки утра/ночи → `13:00–19:00`, `8–11` без «вечера» → `08:00–11:00`, `12` без «ночи» → `12:00`;
- разделение неопределённости: «завтра примерно в 3» даёт `dateApproximate: false`, `dueTime: "15:00"` и пометку об ориентировочности времени в `description`; если время не упоминалось — строго `dueTime: null`;
- правило `priority`: `"urgent"` только при явных маркерах срочности.

`prefetchCommandRunData()` загружает `agent_handlers_base` параллельно с `projects`, `recentContext`, `assistant_router` и `agent_task_create`, не добавляя задержки. В `taskCreateHandler.propose()` (`apps/api/src/features/assistant/command-run/handlers/task-create/index.ts`) базовый промпт автоматически подклеивается перед промптом обработчика:

```ts
// apps/api/src/features/assistant/command-run/handlers/task-create/index.ts
const [basePrompt, prompt] = await Promise.all([
  context.prefetchedHandlersBasePrompt !== undefined
    ? Promise.resolve(context.prefetchedHandlersBasePrompt)
    : context.deps.prompts.getByName(COMMAND_PROMPT_NAMES.handlersBase),
  context.prefetchedTaskCreatePrompt !== undefined
    ? Promise.resolve(context.prefetchedTaskCreatePrompt)
    : context.deps.prompts.getByName(COMMAND_PROMPT_NAMES.taskCreate),
]);
if (!prompt) {
  throw new CommandPipelineError("prompt_not_configured");
}
const systemPrompt = basePrompt ? `${basePrompt.text}\n\n${prompt.text}` : prompt.text;
```

Если `agent_handlers_base` отсутствует в БД (`null`), обработчик продолжает работать с одним `prompt.text`.

Обновлённые узкие промпты в БД:
- `docs/Prompt/AssistantRouter.md` (`assistant_router` v3): описывает 2-уровневый выбор UUID (подпроект для конкретного клиента/инициативы, корень для общего запроса) и явные границы 7 проектов (включая отделение `Ремонт` и `Саморазвитие` от `Дом и семья`).
- `docs/Prompt/AgentTaskCreate.md` (`agent_task_create` v3): ссылается на общие правила `agent_handlers_base` и описывает семантику `owner` (`null` = Ольга по умолчанию), `assignee` (`null` = Ольга по умолчанию, иначе имя/роль), `nextStep`, а также предохранители контуров (дословный перенос дозировок лекарств/добавок, пометка «предварительно, требует подтверждения» для устных договорённостей, сохранение роли и финансового контура в `description`).

### 4.6. Рефакторинг `CommandRun` и перевалидация черновика

- **Иерархический контекст роутера (`format-context.ts`):** `buildProjectRoutingTree()` сортирует корни и подпроекты по рангу `P1 → P2 → P3` и `name` (`localeCompare(..., "ru")`). `formatProjectsForPrompt()` рендерит корни со строками `priority (lifecycle)`, `role`, `rules`, `profile` и вложенным блоком `Подпроекты:`.
- **Tree-aware retrieval (`task-create/index.ts`):** `retrieve()` вызывает `resolveTaskSearchProjectIds(router.projectId, projects, candidateProjectIds)`:
  - для корня возвращает `[root.id, ...activeChildIds]`;
  - для подпроекта возвращает `[sub.id, parent.id]` (если родитель присутствует в активном списке);
  - при неоднозначном `projectId: null` разворачивает всех кандидатов и дедуплицирует ID.
- **Передача правил родителя в `task.create`:** `formatProjectSection()` при выборе подпроекта передаёт оба названия (`Родитель / Подпроект` и `Родительский проект`), `roleSummary` (подпроекта или родителя) и объединённые уникальные `rules` родителя и подпроекта.
- **Схема и валидация (`schemas.ts`, `validate-draft.ts`):**
  - в `taskCreateLlmOutputSchema` добавлены nullable-поля `owner`, `assignee`, `nextStep`;
  - `validateTaskDraft()` денормализует `parentProjectId`/`parentProjectName`, очищает пустые значения, обнуляет `nextStep`, если он дословно совпадает с `title`, добавляет `parentProjectName / projectName` и `(исполнитель: ...)` в `assistantSummary`, а имена project-кандидатов форматирует с родителем. `missingFields` остаётся строго `("title" | "projectId" | "dueDate")[]` — отсутствие `owner`/`assignee`/`nextStep` не переводит черновик в `NEEDS_CLARIFICATION`;
  - `revalidateManualTaskDraft()` используется в `PATCH /api/pending-actions/:id`: принимает частичный патч, пересчитывает `projectName`/`parentProjectId`/`parentProjectName`, валидирует `dueDate`/`dueTime`/`dateApproximate`, пересчитывает `missingFields`, автоматически переключает `NEEDS_CLARIFICATION ↔ PENDING` и убирает project-кандидатов, как только `projectId` выбран.
- **Forward-compatible контракты (`entities/pending-action/model/types.ts`):** зафиксированы типы `ProjectCreatePayload` и `ProjectNoteCreatePayload` для будущих инструментов Фазы 2.

### 4.7. HTTP API и связь с `assistant_runs`

В `apps/api/src/app/app.ts` зарегистрированы 4 новых модуля роутов:

| Группа | Маршруты | Особенности |
|---|---|---|
| Проекты (`projects.routes.ts`) | `GET /api/projects`, `GET /api/projects/:id`, `POST /api/projects`, `PATCH /api/projects/:id`, `POST /api/projects/:id/archive`, `POST /api/projects/:id/restore` | `GET /api/projects` возвращает корни с вложенными `subprojects[]`, `subprojectsCount` и `treeActiveTasksCount` |
| Заметки (`project-notes.routes.ts`) | `GET/POST /api/projects/:id/notes`, `PATCH /api/project-notes/:id`, `POST /api/project-notes/:id/confirm-agreement`, `POST /api/project-notes/:id/supersede`, `POST /api/project-notes/:id/archive` | Фильтры `type`, `agreementStatus`, `includeSubprojects`, `includeArchived` |
| Задачи (`tasks.routes.ts`) | `GET /api/tasks`, `GET /api/tasks/:id`, `POST /api/tasks`, `PATCH /api/tasks/:id`, `POST /api/tasks/:id/status` | Фильтры `projectId`, `includeSubprojects`, `status`, `assignee`, `dateFrom`, `dateTo`, `includeArchivedProjects`; валидация `YYYY-MM-DD` и `HH:mm` |
| Подтверждения (`pending-actions.routes.ts`) | `GET /api/pending-actions`, `GET /api/pending-actions/:id`, `PATCH /api/pending-actions/:id`, `POST /api/pending-actions/:id/confirm`, `POST /api/pending-actions/:id/cancel` | `PATCH` валидирует через `revalidateManualTaskDraft`; `confirm` идемпотентен; истёкшие записи переводятся в `EXPIRED` |

В `getRunHistoryById()` (`apps/api/src/features/assistant/voice-input/model/transcript-history.ts`) для завершённых запусков (`status === "DONE"`) дополнительно подтягивается `pendingActionId` через `pendingActionsRepository.findByRunId()`.

### 4.8. Интеграция `apps/web` с API

- **API-слой и сторы:** добавлен `apps/web/src/shared/api/http.ts` (`apiRequest`, `ApiClientError`), клиенты `entities/project/api/projects-api.ts`, `entities/task/api/tasks-api.ts`, `entities/pending-action/api/pending-actions-api.ts`. `useProjectStore` и `useTaskStore` переведены с локальных массивов на асинхронные запросы к `apps/api`; добавлен `usePendingActionStore` (список, `busyIds`, `confirmedNotices`, `dismissedIds`).
- **Проекты (`/projects`, `/projects/[id]`, `/projects/new`):**
  - `ProjectsPage` отображает только корневые проекты (`parentId === null`), отсортированные по `P1 → P2 → P3`, с бейджами приоритета, режима (для не-`PERMANENT`), числа подпроектов и `treeActiveTasksCount`.
  - `ProjectDetailPage` загружает дерево, задачи и историю заметок через `fetchProjectDetailApi(id, { includeArchivedNotes: true })`: для подпроекта выводит ссылку назад к родителю, в `ProjectOverview` — сворачиваемый блок «Роль и правила контура», для корня — секцию «Подпроекты» с переходом на `/projects/new?parentId=<id>`, в `ProjectMaterialsSection` — статусы договорённостей (`Предварительная` / `Подтверждена` / `Заменена`), кнопку подтверждения, модалку `supersede` и скрываемую историю замен.
  - `ProjectForm` поддерживает `?parentId=...`, выбор родителя только среди активных корней, приоритет, режим, `roleSummary` и `rules`.
- **Задачи (`/tasks`, `/tasks/new`, `/tasks/[id]`):**
  - `TasksPage` группирует задачи по корневому проекту (`parentProjectId ?? project.parentId ?? projectId`), отсортированному `P1 → P2 → P3`, на `TaskItem` выводятся бейджи подпроекта и внешнего исполнителя (скрывается, если указана «Ольга»), а также пометка `~ ориентировочно`.
  - `TaskForm` использует 2-уровневый селектор проектов и редактируемые поля `owner`, `assignee` (плейсхолдер «Ольга (по умолчанию)») и `nextStep`.
- **Подтверждения на `/agent` (`AgentPage`, `PendingActionCard`, `PendingActionEditSheet`):**
  - При открытии запрашиваются `GET /api/pending-actions?includeExpired=true` и проекты; при переходе любого запуска в `useAssistantRunStore` в `DONE` список `pending_actions` автоматически обновляется.
  - Карточка `PendingActionCard` показывает статус (`Готово к сохранению` / `Нужно уточнить` / `Срок действия истёк`), проект/подпроект (`Родитель · Подпроект`), дату/время, `owner ?? "Ольга"`, `assignee ?? "Ольга"`, `nextStep`, `description`, неблокирующий блок `payload.warnings` и чипсы быстрого выбора проекта в 1 тап (сразу шлют `PATCH`).
  - `PendingActionEditSheet` редактирует все поля черновика (включая `owner`, `assignee`, `nextStep`) через `PATCH /api/pending-actions/:id`.
  - `Подтвердить` вызывает `POST /api/pending-actions/:id/confirm`, показывает баннер «Задача создана» со ссылками на `/tasks/:id` и `/projects/:id` и обновляет сторы задач и проектов; `Отменить` вызывает `POST /api/pending-actions/:id/cancel`.

---

## 5. Потоки данных

### Голосовой/текстовый запрос → черновик → подтверждённая задача

```text
Голос / текст на /agent
    ↓
executeAssistantRun(assistant, runId, input)
    ├── [параллельно] prefetchCommandRunData()
    │       ├── userSettingsRepository.getTimezone()
    │       ├── projectsRepository.listActiveForRouting()   (2 уровня, скрыты дети архивных корней)
    │       ├── assistantContextRepository.listRecentInContext()
    │       └── promptsRepository: assistant_router, agent_handlers_base, agent_task_create
    └── runVoiceRun(input)
            ├── source === "voice" → STT → onTranscript() (запись text_before + cost)
            └── runValidationRun(rawText, deps, { skipLlmForShortCleanText: source === "text" })
                    ├── source === "text" && ok && len <= 100 → пропуск LLM
                    └── source === "voice" (всегда) → LLM-редактор без reasoning
    ↓ textAfter
runCommandRun(...)
    ├── runRouter() → formatProjectsForPrompt() (P1→P2→P3, 2 уровня) → LLM #1
    │       └── intent = "unknown" → завершение без pending_action
    └── [параллельно] taskCreateHandler
            ├── retrieve() → resolveTaskSearchProjectIds() → FTS/pg_trgm по дереву
            └── propose() → systemPrompt = agent_handlers_base + "\n\n" + agent_task_create → LLM #2
    ↓
validateTaskDraft() → CommandProposal (parentProject*, owner/assignee/nextStep, warnings, missingFields)
    ↓
finalizeAssistantRun() [транзакция]
    └── assistant_runs=DONE + pending_actions (TTL 12ч) + USER/ASSISTANT в assistant_context
    ↓
/agent (useAssistantRunStore видит DONE) → GET /api/pending-actions
    ├── Быстрый выбор проекта / PendingActionEditSheet → PATCH /api/pending-actions/:id → revalidateManualTaskDraft()
    ├── «Отменить» → POST /api/pending-actions/:id/cancel → status=CANCELLED
    └── «Подтвердить» → POST /api/pending-actions/:id/confirm [FOR UPDATE транзакция]
            ├── tasksRepository.create() → запись в tasks
            └── pending_actions: status=APPLIED, result_entity_id=task.id
            ↓
        обновление сторов /tasks и /projects + уведомление со ссылками
```

### Договорённости и история замен

```text
AddEntrySheet (kind = "AGREEMENT")
    ↓
POST /api/projects/:id/notes → agreement_status = 'TENTATIVE', is_active = true
    ├── «Подтвердить договорённость» → POST /api/project-notes/:id/confirm-agreement → 'CONFIRMED'
    └── «Обновить версией» → POST /api/project-notes/:id/supersede [транзакция]
            ├── INSERT новая запись (is_active = true, TENTATIVE для AGREEMENT)
            └── UPDATE старая запись (is_active = false, archived_at = now(), superseded_by_id = new.id, REVISED)
```

---

## 6. Граничные случаи и обработка ошибок

- **3-й уровень вложенности или перенос корня с детьми:** отклоняется сервисом `projectsRepository.create()` (`400 invalid_parent_project`) и дополнительно блокируется триггером `projects_enforce_max_depth_trg` в PostgreSQL.
- **Подпроект в архивном корне:** создание нового подпроекта и задачи отклоняется (`400 invalid_parent_project` / `project_archived`); существующие подпроекты архивного корня не перезаписываются, а скрываются из `listActiveForRouting()` и `tasksRepository.list()` и автоматически возвращаются при восстановлении корня.
- **Опциональные поля `owner` / `assignee` / `nextStep`:** пустые строки нормализуются в `null`, `nextStep === title` обнуляется; отсутствие этих полей не переводит черновик в `NEEDS_CLARIFICATION`. В UI `null` для `owner` и `assignee` интерпретируется как «Ольга».
- **Незаполненные обязательные поля (`title`, `projectId`, `dueDate`):** `PATCH /api/pending-actions/:id` возвращает обновлённую карточку в `NEEDS_CLARIFICATION`, а `POST .../confirm` отклоняет подтверждение с `400 pending_action_incomplete`.
- **Повторное подтверждение / отмена / истечение срока (12 ч):** `confirm()` под `FOR UPDATE` для уже `APPLIED` записи идемпотентно возвращает `200` с существующей задачей; для `CANCELLED` или истёкших (`expires_at <= now()`) возвращает `409` (`pending_action_cancelled` / `pending_action_expired`, при необходимости переводя статус в `EXPIRED`); повторный `cancel()` для `CANCELLED` идемпотентен.
- **Подтверждение/замена `project_notes`:** попытка записать `agreement_status` для записи не типа `AGREEMENT` обнуляется в репозитории и дополнительно запрещена `CHECK`-ограничением БД; `confirmAgreement()` для не-`AGREEMENT` возвращает `400 not_an_agreement`, для неактивной записи — `409 project_note_inactive`.
- **Короткие голосовые vs текстовые запросы:** голосовой запрос длиной ≤ 100 символов всегда проходит LLM-редактор `ValidationRun` (исправление ошибок STT); при отсутствии `agent_handlers_base` в БД `taskCreateHandler.propose()` использует только `agent_task_create`, а при отсутствии самого `agent_task_create` бросает `CommandPipelineError("prompt_not_configured")`.
- **Сброс тестовых проектов (`--reset`):** при пересоздании 7 проектов открытые `pending_actions`, ссылавшиеся на удалённые UUID, переводятся в `EXPIRED`, чтобы UI не пытался подтвердить невалидный `projectId`.
- **Отказоустойчивость поиска дублей и некорректных дат/времени:** сбой `findSimilarActiveTasks()` логируется и не прерывает создание черновика; невалидная дата сбрасывается вместе с `dueTime` и `dateApproximate`, невалидное время сбрасывается с сохранением валидной даты.
