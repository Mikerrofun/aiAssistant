---

**Дата:** 01.01.2027
**Теги:** #features #assistant #reminder-create #hybrid-search #embeddings

---

# Создание и замена напоминаний (`reminder.create`) и гибридный поиск задач

## 1. Зачем

До этой реализации контур `CommandRun` умел обрабатывать только создание новой задачи (`task.create`). Любой запрос вида «напомни о задаче по уставу АНО» или «перенеси напоминание по медиаплану ЭДАС на завтра в 15:00» либо попадал в `unknown`, либо пытался создать новую задачу. Поиск похожих задач в `tasks` опирался только на строгий `FTS (russian) + pg_trgm`, не учитывал семантическую близость и использовался исключительно для предупреждений о дублях.

Фича добавляет:

- намерение `reminder.create` в роутер и отдельный доменный обработчик с черновиком подтверждения в `pending_actions` (прямой записи в `reminders` до подтверждения пользователем нет);
- замену активного `PENDING`-напоминания (`kind !== "OVERDUE_3_DAYS"`) без создания дублей, с явным отображением старого и нового времени в резюме и карточке подтверждения;
- автоматическое значение времени по умолчанию (`-2 ч` от срока задачи или `+2 ч` от текущего момента) без перевода черновика в `NEEDS_CLARIFICATION`;
- векторное хранилище задач `tasks.embedding` (`vector(4096)`, `qwen/qwen3-embedding-8b`) с write-path обновлением после коммита, батчевым lazy backfill и гибридным поиском (`Vector + FTS + pg_trgm + RRF`), переиспользуемым в `reminder.create`, `task.create` и будущих ручках изменения задач;
- fast-path для `mode: "candidates"`, который при `<= 15` активных неархивных задачах отдаёт их модели напрямую без обращения к Embedding API и поисковым веткам.

---

## 2. Где/что уже было

- **Контур `CommandRun` / `AssistantRun`:** переиспользованы `runCommandRun`, `prefetchCommandRunData`, `runRouter`, `ACTION_HANDLERS`, `callStructuredLlm`, `buildCalendar`, `formatCalendarForPrompt`, `formatRecentContextForPrompt`, а также транзакционная финализация `finalizeAssistantRun` (`DONE`, биллинг, `pending_actions`, пара реплик `USER` / `ASSISTANT` в `assistant_context`).
- **Напоминания и таймзона:** вся логика нормализации и вычисления времени опирается на существующие `normalizeReminderDraft`, `computeRemindAt`, `zonedDateTimeToUtc`, `remindersRepository` (`listPendingByTaskIds`, `create`, `cancelById`), константу `DAY_BEFORE_TODAY_FALLBACK_HOURS = 2` и `userSettingsRepository.getTimezone()`.
- **Текстовые индексы БД:** в таблице `tasks` уже были GIN-индексы `tasks_search_fts_idx`, `tasks_title_trgm_idx` и `tasks_description_trgm_idx` — они переиспользованы в текстовой ветке гибридного поиска.
- **Промпты и сидирование:** загрузка промптов через `promptsRepository.getByName` и авто-версионирование `upsertPromptWithAutoVersion` в `apps/api/src/shared/db/seed.ts` переиспользованы для обновлённого `assistant_router` и нового `agent_reminder_create`.
- **LLM-конфиг и ретраи:** `apps/api/src/integrations/embeddings/` повторяет паттерн `integrations/llm/` — централизованное чтение env в `shared/lib/env.ts`, ошибки `AdapterError` / `ConfigError` и `withRetry` из `shared/lib/retry.ts`.
- **Замена `search_embeddings`:** ранее существовавшая таблица `search_embeddings` (`vector(1536)`) и enum `search_embedding_entity_type` удалены миграцией `0011_drop_search_embeddings.sql` вместе со схемой `schema/search.ts` и очисткой в `sync-projects-map.ts`. Единственным хранилищем векторов задач является `tasks.embedding` (`vector(4096)`).

---

## 3. Архитектура

### Структура модулей

```
AssistantRun (features/assistant/assistant-run)
├── CommandRun (features/assistant/command-run)
│   ├── Router (assistant_router)         — task.create | reminder.create | unknown
│   ├── ACTION_HANDLERS
│   │   ├── task.create (parallel)        — retrieve(duplicates) ∥ propose(agent_task_create)
│   │   └── reminder.create (sequential)  — retrieve(candidates) → propose(agent_reminder_create)
│   └── lib/build-proposal.ts             — общая сборка CommandProposal (TTL 12ч)
├── Task Search & Embeddings (entities/task)
│   ├── lib/task-embedding-text.ts        — нормализация 4 полей + SHA-256 + детектор изменений
│   ├── lib/rrf.ts                        — Reciprocal Rank Fusion (k = 50) с мягким бустом проекта
│   ├── api/task-embeddings.service.ts    — ensureTaskEmbedding + backfillMissingActiveTaskEmbeddings
│   ├── api/task-search.service.ts        — единый поиск (candidates / duplicates, fast-path, fallback)
│   └── api/tasks.repository.ts           — SQL-слой с TASK_BASE_COLUMNS без embedding
├── Embeddings Integration (integrations/embeddings)
│   └── openrouter-embeddings.ts          — POST /embeddings (OPENROUTER_EMBEDING_KEY, 4096 dims)
├── Confirm & Patch Dispatch (entities/pending-action + routes/pending-actions.routes.ts)
│   └── confirm() / PATCH                 — общая обвязка, ветвление по actionType
└── Web Review UI (apps/web)
    ├── PendingActionCard                 — ветвление task.create / reminder.create, быстрый выбор задачи
    └── PendingActionEditSheet            — выбор задачи + правило/время напоминания
```

### Ответственность и контракты модулей

| Модуль / функция | Ответственность | Принимает → возвращает | Взаимодействия |
|---|---|---|---|
| `openRouterEmbeddingsClient` | HTTP-клиент OpenRouter `/embeddings` с проверкой размерности `4096` | `texts: readonly string[], config?` → `EmbeddingsResult` | `fetch`, `withRetry`, `getEmbeddingConfig()` |
| `ensureTaskEmbedding` | Best-effort расчёт и запись вектора одной задачи при смене хэша/модели | `taskId, deps?` → `{ updated, skipped, failed }` | `tasksRepository.findEmbeddingSourceById`, `embedText`, `tasksRepository.setEmbedding` |
| `backfillMissingActiveTaskEmbeddings` | Батчевое ленивое дозаполнение активных задач с `embedding IS NULL` или старой моделью | `deps?` → `TaskEmbeddingBackfillResult` | `listActiveTasksNeedingEmbedding`, `embedTexts` (батчами по `64`), `setEmbedding` |
| `searchActiveTasks` | Единая точка гибридного поиска с fast-path и fallback на `FTS + pg_trgm` | `SearchActiveTasksInput` → `SearchActiveTasksResult` | `listActiveTasksForSearch`, `backfillMissing`, `embedText`, `findActiveTasksByVector`, `findActiveTasksByText`, `fuseTaskSearchWithRrf` |
| `reminderCreateHandler` | Обработчик `reminder.create` в последовательном режиме `retrieve → propose` | `ActionHandlerContext` → `ReminderCreateProposal` | `searchActiveTasks`, `remindersRepository.listPendingByTaskIds`, `callStructuredLlm`, `validateReminderDraft` |
| `validateReminderDraft` | Проверка `taskId`, дефолтов `±2 ч`, режима `create`/`replace` и резюме | `ValidateReminderDraftInput` → `ReminderCreateProposal` | `resolveReminderDraftForExistingTask`, `buildReminderCreateProposal` |
| `revalidateManualReminderDraft` | Пересчёт черновика при `PATCH /api/pending-actions/:id` | `RevalidateManualReminderDraftInput` → `{ payload, status, clarificationQuestion, candidates }` | `resolveReminderDraftForExistingTask` |
| `pendingActionsRepository.confirm` | Общая транзакционная обвязка подтверждения с диспетчеризацией по `actionType` | `id, now, timezone?` → `ConfirmPendingActionResult` | `applyTaskCreateInTx`, `applyReminderCreateInTx`, post-commit `ensureTaskEmbedding` |

### Режим выполнения обработчиков `CommandRun`

```
task.create     (parallel):   routing ─┬─→ retrieve(duplicates) ─┐
                                       └─→ propose(LLM)          ├─→ validateDraft → saving → done
reminder.create (sequential): routing ───→ retrieve(candidates) ─→ propose(LLM) → validateDraft → saving → done
unknown:                      routing ──────────────────────────────────────────→ saving → done (без pending_action)
```

---

## 4. Реализация

### 4.1. Конфигурация и клиент эмбеддингов

В `apps/api/src/features/assistant/models/registry.ts` тип `ModelDefinition.kind` расширен значением `"embedding"`, в `MODEL_CATALOG` добавлена модель `qwen/qwen3-embedding-8b`, а в `ModelCase` / `BASE_CASES` — кейс `reminderCreate` (та же цепочка моделей, что и у `taskCreate`). Публичный контракт `getPublicModelSettings()` не изменён. `AssistantStageKey` в `apps/api/src/features/assistant/models/types.ts` расширен значением `"reminderCreate"`.

```ts
// apps/api/src/shared/lib/env.ts
export const TASK_EMBEDDING_DIMENSIONS = 4096;

export function getEmbeddingConfig(): EmbeddingConfig {
  return {
    baseUrl: requireProviderBaseUrl("openrouter"),
    // Dedicated key (exact env name with single "D") isolates embedding billing/limits from OPENROUTER_API_KEY.
    apiKey: requireEnv("OPENROUTER_EMBEDING_KEY"),
    model: MODEL_CATALOG["qwen/qwen3-embedding-8b"].id,
    dimensions: TASK_EMBEDDING_DIMENSIONS,
    timeoutMs: Math.max(1, Math.floor(optionalNumber("EMBEDDING_TIMEOUT_MS", 15_000))),
    retryAttempts: Math.max(1, Math.floor(optionalNumber("EMBEDDING_RETRY_ATTEMPTS", 2))),
  };
}
```

**`openRouterEmbeddingsClient` (`apps/api/src/integrations/embeddings/openrouter-embeddings.ts`)**

- Отправляет `POST ${config.baseUrl}/embeddings` с заголовком `Authorization: Bearer ${config.apiKey}` и телом `{ model: config.model, input: texts }` (без усечения размерности).
- Проверяет, что `body.data` имеет ту же длину, что и `texts`, сортирует элементы по `index`, проверяет непрерывность индексов и точную длину каждого вектора `config.dimensions` (`4096`) с конечными числами. При нарушении выбрасывает `AdapterError("invalid_embedding_response", ..., { retryable: false })`.
- Парсит `usage`: `prompt_tokens`, `total_tokens` и опциональный `cost`; если `cost` отсутствует, возвращает `costUsd: null` без ошибки.
- Оборачивает запрос в `AbortController` (`timeoutMs`) и `withRetry` (`retryAttempts`). Константа `EMBEDDING_BATCH_SIZE = 64` вынесена в `apps/api/src/integrations/embeddings/config.ts`.

### 4.2. Схема БД и безопасные проекции `tasks`

В `apps/api/src/shared/db/schema/projects.ts` (миграция `apps/api/drizzle/0010_tasks_embedding.sql`) в `tasks` добавлены nullable-колонки:

- `embedding vector(4096)`
- `embedding_model text`
- `embedding_content_hash text`

HNSW-индекс на `tasks.embedding` **не создаётся**: в `pgvector` жёсткий лимит HNSW составляет `2000` измерений для `vector` (`4000` для `halfvec`). Используется точный cosine-поиск (`<=>`) и компактный частичный B-tree индекс `tasks_missing_embedding_idx` на `("id")` с предикатом `status = 'IN_PROGRESS' AND is_active = true AND embedding IS NULL`.

Миграция `apps/api/drizzle/0011_drop_search_embeddings.sql` удаляет таблицу `search_embeddings` и enum `search_embedding_entity_type`.

В `apps/api/src/entities/task/api/tasks.repository.ts` все обычные чтения и `.returning()` (`findById`, `findActiveTaskWithProjectById`, `list`, `create`, `update`, `setStatus`, а также ветка идемпотентности в `pendingActionsRepository.confirm`) используют явную проекцию `TASK_BASE_COLUMNS`, исключающую `embedding` (~16 КБ на строку), `embeddingModel` и `embeddingContentHash`.

### 4.3. Текст векторизации, write-path и lazy backfill

```ts
// apps/api/src/entities/task/lib/task-embedding-text.ts
export function buildTaskEmbeddingText(input: TaskEmbeddingTextInput): string
export function computeTaskEmbeddingHash(text: string): string
export function hasTaskEmbeddingInputChanged(
  before: Pick<TaskRecord, "projectId" | "title" | "description" | "assignee">,
  after: Pick<TaskRecord, "projectId" | "title" | "description" | "assignee">,
): boolean
```

`buildTaskEmbeddingText` собирает непустые нормализованные поля с новой строки в формате `Проект: <parent / project>`, `Задача: <title>`, `Описание: <description>`, `Исполнитель: <assignee>` (пустые поля пропускаются без заглушек). `computeTaskEmbeddingHash` считает SHA-256 от этой строки.

**Write-path (`ensureTaskEmbedding`):**

- Вызывается в режиме best-effort **строго после коммита** транзакции в трёх точках:
  1. `POST /api/tasks` (`apps/api/src/app/routes/tasks.routes.ts`);
  2. `PATCH /api/tasks/:id` — только если `hasTaskEmbeddingInputChanged(existing, updated)` вернула `true` (правка только `dueDate`, `dueTime`, `priority` или `status` не вызывает API);
  3. `pendingActionsRepository.confirm()` для `task.create` — только при `alreadyApplied === false`, чтобы сетевой вызов не удерживал `FOR UPDATE`-блокировку.
- `POST /api/tasks/:id/status` вектор не пересчитывает. Массовый пересчёт при переименовании проекта не выполняется.
- Внутри `ensureTaskEmbedding` читается `findEmbeddingSourceById(taskId)` (4 поля + имена проекта и родителя + `embeddingModel`, `embeddingContentHash`, булево `hasEmbedding` без чтения самого вектора). Если вектор есть, модель и хэш совпадают — вызов API пропускается.
- `tasksRepository.setEmbedding` не изменяет `tasks.updated_at`, чтобы фоновая запись векторов не сбивала сортировку задач по свежести и ETag-синхронизацию.

**Lazy backfill (`backfillMissingActiveTaskEmbeddings`):**

- Читает `listActiveTasksNeedingEmbedding(config.model)`: активные задачи (`IN_PROGRESS`, `is_active = true`, без архивных проектов и их архивных подпроектов), у которых `embedding IS NULL` либо `embedding_model IS DISTINCT FROM model`.
- Если таких задач нет — завершается без сетевых вызовов.
- Иначе отправляет тексты батчами по `EMBEDDING_BATCH_SIZE = 64` через `embedTexts` и сохраняет каждый вектор через `setEmbedding`. При любой ошибке (включая `ConfigError` или таймаут) возвращает `{ attempted, updated, failed: true, error }`, не прерывая основной запрос.

### 4.4. Гибридный поиск задач (`searchActiveTasks`)

Константы вынесены в `apps/api/src/entities/task/model/config.ts`:

- `TASK_SEARCH_RRF_K = 50`, `TASK_SEARCH_VECTOR_TOP_K = 20`, `TASK_SEARCH_TEXT_TOP_K = 20`;
- `TASK_SEARCH_CANDIDATES_LIMIT = 15`, `TASK_SEARCH_DUPLICATES_LIMIT = 5`;
- для `duplicates`: `TASK_SEARCH_DEFAULT_MIN_TRGM_SIMILARITY = 0.45`, `TASK_SEARCH_FTS_MIN_TRGM_OVERLAP = 0.3`, `TASK_SEARCH_DUPLICATES_MIN_VECTOR_SIMILARITY = 0.78`;
- для `candidates`: `TASK_SEARCH_CANDIDATES_MIN_TRGM_SIMILARITY = 0.15`, `TASK_SEARCH_PROJECT_BOOST = 0.004`, `TASK_SEARCH_PROJECT_CANDIDATE_BOOST = 0.002`.

```ts
// apps/api/src/entities/task/api/task-search.service.ts
export async function searchActiveTasks(
  input: SearchActiveTasksInput,
  deps: TaskSearchServiceDeps = defaultDeps,
): Promise<SearchActiveTasksResult>
```

Поведение зависит от режима `mode`:

- **`mode: "candidates"`** (используется в `reminder.create`):
  1. **Fast-path:** через `listActiveTasksForSearch(limit + 1)` проверяется число всех активных неархивных задач. Если `allActive.length <= limit` (`<= 15`), они возвращаются сразу (`usedVectorSearch: false`) без backfill, embedding API, vector- и text-запросов.
  2. Если задач больше `15`, запускается `backfillMissing()` и затем параллельно выполняются текстовая ветка (мягкий `FTS` + `pg_trgm >= 0.15`, включая `word_similarity` по `assignee`, без `WHERE project_id`) и векторная ветка (1 эмбеддинг для `query`, точный cosine-поиск `<=>`).
  3. Списки объединяются через `fuseTaskSearchWithRrf` (`k = 50`). `projectId` и `projectCandidateIds` от роутера используются только как мягкий буст (`+0.004` / `+0.002`). Возвращается до `15` задач.
- **`mode: "duplicates"`** (используется в `task.create`):
  - Fast-path отключён. Область поиска ограничивается `projectIds` / `projectId` (если переданы).
  - Текстовая ветка требует `trgmScore >= 0.3` даже на FTS-совпадениях или `trgmScore >= 0.45`; векторная ветка фильтруется по `minSimilarity = 0.78`.
  - `fuseTaskSearchWithRrf` вызывается с `preserveSimilarityScore: true`: порядок определяется RRF, но в поле `score` сохраняется калиброванный `max(vectorScore, textScore)` в `[0, 1]`, чтобы порог `SIMILAR_TASK_MIN_SCORE = 0.55` в `validateTaskDraft` продолжал корректно отсекать слабые совпадения.

В обоих режимах при `backfill.failed === true` или ошибке `embedText`/cosine-запроса возвращается срез только текстовой ветки (`usedVectorSearch: false`).

### 4.5. Роутер, промпты и обработчик `reminder.create`

- **`docs/Prompt/AssistantRouter.md`:** расширен `intent` до `"task.create" | "reminder.create" | "unknown"` с правилами разделения: создание новой задачи (даже с фразой «напомни…») → `task.create`, добавление или перенос напоминания к уже существующей задаче → `reminder.create`. Для `reminder.create` в `searchKeywords` попадают 1–6 смысловых слов искомой задачи без слов «напомни», «перенеси», дат и времени.
- **`docs/Prompt/AgentReminderCreate.md`:** узкий промпт выбора `taskId` строго из переданного списка кандидатов и извлечения `reminder`. Подклеивается между `agent_handlers_base` и `agent_reminder_rules`. Зарегистрирован в `COMMAND_PROMPT_NAMES.reminderCreate` и `apps/api/src/shared/db/seed.ts` (в `ASSISTANT_TOOLS` также добавлен `reminder.create`).
- **`routerOutputSchema` (`apps/api/src/features/assistant/command-run/model/schemas.ts`):** расширен enum намерений, `reminderDraftLlmSchema` экспортирована для переиспользования в `taskCreateLlmOutputSchema` и `reminderCreateLlmOutputSchema` (`taskId`, `candidateTaskIds`, `clarificationQuestion`, `reminder`).
- **`runCommandRun` (`apps/api/src/features/assistant/command-run/index.ts`):** в `ActionHandler` добавлены `executionMode?: "parallel" | "sequential"` и `stageKey: "taskCreate" | "reminderCreate"`. Для `reminder.create` (`sequential`) сначала параллельно с записью стадии `proposing` выполняется `retrieve()`, и только после этого вызывается `propose()` с уже найденными задачами и их текущими активными `PENDING`-напоминаниями (без `OVERDUE_3_DAYS`).
- **`validateReminderDraft` и `resolveReminderDraftForExistingTask` (`apps/api/src/features/assistant/command-run/handlers/reminder-create/validate-draft.ts`):**
  - Принимает `draft.taskId`, только если он присутствует в списке кандидатов из `retrieve()`; выдуманный UUID сбрасывается в `null`.
  - **Ветка `taskId === null`:** `status = "NEEDS_CLARIFICATION"`, в `candidates` складывается до `REMINDER_CLARIFICATION_CANDIDATES_MAX = 5` вариантов `kind: "target_task"` (из валидных `draft.candidateTaskIds` либо верхних кандидатов `retrieve()`). Нормализованный `draft.reminder` сохраняется в `payload`, чтобы не потерять уже названное время после ручного выбора задачи.
  - **Ветка валидного `taskId`:** всегда `status = "PENDING"`. Если `draft.reminder` задан и `computeRemindAt` возвращает будущий момент — используется он (`usedDefaultTime: false`). Если напоминание не задано (или вычисленный слот невозможен/в прошлом): при наличии у задачи `dueDate` + `dueTime` и `dueUtc - 2 ч > now` ставится `-2 ч` (`CUSTOM`, `isApproximate: false`, `usedDefaultTime: true`); иначе — `now + 2 ч` (`CUSTOM`, `isApproximate: true`, `usedDefaultTime: true`).
  - Если у задачи уже есть активное `PENDING`-напоминание с `kind !== "OVERDUE_3_DAYS"`, заполняются `operation: "replace"`, `existingReminderId`, `existingRemindAt`; в `assistantSummary` явно пишется `Будет заменено напоминание ...: <старое> → <новое>`.

### 4.6. Общий слой `pending_actions`, финализация и HTTP-контракты

**Контракты (`entities/pending-action/model/types.ts`, `command-run/model/types.ts`):**

- Добавлен `ReminderCreatePayload` (`taskId`, `taskTitle`, `taskDueDate`, `taskDueTime`, `projectId`, `projectName`, `parentProjectId`, `parentProjectName`, `reminder`, `resolvedRemindAt`, `isApproximate`, `operation: "create" | "replace"`, `existingReminderId`, `existingRemindAt`, `usedDefaultTime`).
- `PendingActionCandidate` расширен вариантом `kind: "target_task"` (`taskId`, `projectId`, `projectName`, `parentProjectName`, `title`, `dueDate`, `dueTime`, `score`, `existingRemindAt`).
- `CommandProposal` переведён на discriminated union `TaskCreateProposal | ReminderCreateProposal`. Сборка вынесена в `apps/api/src/features/assistant/command-run/lib/build-proposal.ts`.

**Адаптивная финализация `AssistantRun`:**

- В `apps/api/src/features/assistant/assistant-run/index.ts` хелпер `buildAssistantContextMetadata(commandRun)` формирует `userContextMetadata` и `assistantContextMetadata`: для `reminder.create` дополнительно сохраняет `taskId`, `operation` и (при замене) `existingReminderId`.
- `finalizeAssistantRun` (`persist-run.ts`) остаётся общей транзакционной точкой и принимает готовые объекты метаданных без ветвлений по доменным ручкам.

**HTTP-ручки `pending_actions`:**

- **`PATCH /api/pending-actions/:id` (`apps/api/src/app/routes/pending-actions.routes.ts`):** принимает опциональный `taskId` и после общих проверок UUID, TTL и статуса ветвится по `existing.actionType`: `task.create` → `revalidateManualTaskDraft`; `reminder.create` → проверка активности задачи через `tasksRepository.findActiveTaskWithProjectById`, загрузка текущего `PENDING`-напоминания (`kind !== "OVERDUE_3_DAYS"`), вызов `revalidateManualReminderDraft`.
- **`POST /api/pending-actions/:id/confirm` (`pendingActionsRepository.confirm()`):** сохраняет общую блокировку `FOR UPDATE`, проверку `APPLIED` (идемпотентность), `CANCELLED`, `EXPIRED` и ветвится на `applyTaskCreateInTx` и `applyReminderCreateInTx`:
  - `task.create`: создаёт задачу (+ опционально напоминание) в транзакции; после коммита при `!alreadyApplied` вызывает `await ensureTaskEmbedding(createdEntity.id)`.
  - `reminder.create`: в транзакции проверяет активность задачи (`findActiveTaskWithProjectById`), рассчитывает `remindAt` через `computeRemindAt` (предпочитая `payload.reminder`, иначе `payload.resolvedRemindAt` как `CUSTOM`), отменяет все активные `PENDING`-напоминания задачи с `kind !== "OVERDUE_3_DAYS"` через `cancelById`, создаёт новое `PENDING`-напоминание и переводит `pending_action` в `APPLIED` с `resultEntityId = created.id`.
  - Ответ `POST /api/pending-actions/:id/confirm` возвращает `{ pendingAction, createdEntity, createdReminder }`, где `createdReminder` содержит сериализованный `reminder`, `taskId`, `taskTitle`, `replacedReminderId` и актуальный массив `reminders` задачи.

### 4.7. Клиентская часть (`apps/web`)

- В `apps/web/src/entities/assistant-run/model/types.ts` подпись стадии `proposing` изменена на «Подготовка действия…».
- В `apps/web/src/entities/pending-action/model/types.ts` `PendingAction` переведён на discriminated union `TaskCreatePendingAction | ReminderCreatePendingAction`, добавлен кандидат `target_task`, поля `taskId` в `PatchPendingActionInput` и `createdReminder` в `ConfirmPendingActionResponse`.
- `PendingActionCard` (`apps/web/src/features/pending-action-review/ui/pending-action-card.tsx`) ветвится на `ReminderActionCard`:
  - при `NEEDS_CLARIFICATION` выводит вопрос и кликабельные варианты задач из `target_task`, клик вызывает `PATCH /api/pending-actions/:id` с `{ taskId }`;
  - название выбранной задачи является ссылкой на `/tasks/${payload.taskId}`;
  - при `operation === "replace"` отображается предупреждение о замене с показом старого и нового времени (`old → new`).
- `PendingActionEditSheet` (`apps/web/src/features/pending-action-review/ui/pending-action-edit-sheet.tsx`) для `reminder.create` показывает выбор задачи (сначала `target_task`-кандидаты, затем активные задачи из `useTaskStore`) и контролы типа/даты/времени напоминания (без пункта `NONE`).
- В `apps/web/src/views/agent/ui/agent-page.tsx` при открытии редактирования `reminder.create` подгружаются задачи (`syncTasks()`), а после успешного `confirm()` вызываются `setTaskReminders(taskId, reminders)` и `invalidateTasksSyncMeta()`. В `usePendingActionStore` уведомление `ConfirmedTaskNotice` расширено полями `kind?: "task" | "reminder"` и `replaced?: boolean` со ссылкой на `/tasks/${taskId}`.

---

## 5. Потоки данных

### Поток `reminder.create` (текст или голос → подтверждение)

```
POST /api/voice/transcriptions | POST /api/assistant/text-inputs
    ↓
executeAssistantRun → VoiceRun / ValidationRun → textAfter
    ↓
runCommandRun (prefetched: projects, recentContext, prompts, timezone)
    ├── runRouter (assistant_router) → { intent: "reminder.create", projectId, projectCandidates, searchKeywords }
    ├── persistStageProgress("proposing")
    ├── [sequential] reminderCreateHandler.retrieve()
    │       ├── searchActiveTasks({ query, mode: "candidates", limit: 15, projectId, projectCandidateIds })
    │       │       ├── listActiveTasksForSearch(16) → если <= 15 задач: прямой возврат (0 API-вызовов)
    │       │       └── если > 15: backfillMissingActiveTaskEmbeddings()
    │       │                      → [textBranch ∥ vectorBranch] → fuseTaskSearchWithRrf(k=50)
    │       └── remindersRepository.listPendingByTaskIds(ids) → отсеивает OVERDUE_3_DAYS
    ├── reminderCreateHandler.propose(candidates)
    │       └── callStructuredLlm(agent_handlers_base + agent_reminder_create + agent_reminder_rules)
    └── validateReminderDraft(candidates, draft)
            ├── taskId не найден / неоднозначен / галлюцинация → NEEDS_CLARIFICATION + target_task[]
            └── taskId валиден → дефолт (-2ч до срока или +2ч от now) + operation: create|replace → PENDING
    ↓
finalizeAssistantRun (транзакция)
    ├── assistant_runs → DONE + billingRepository.chargeRunCostDelta
    ├── pending_actions → INSERT (actionType: "reminder.create")
    └── assistant_context → INSERT USER + ASSISTANT (с taskId, operation, existingReminderId)
    ↓
[опционально] PATCH /api/pending-actions/:id ({ taskId?, reminder? }) → revalidateManualReminderDraft
    ↓
POST /api/pending-actions/:id/confirm
    ↓ транзакция FOR UPDATE
    ├── проверка активности задачи (findActiveTaskWithProjectById)
    ├── computeRemindAt()
    ├── отмена активных PENDING-напоминаний (kind !== "OVERDUE_3_DAYS")
    ├── INSERT нового PENDING-напоминания
    └── pending_actions → APPLIED (resultEntityId = reminder.id)
    ↓
apps/web: setTaskReminders(taskId, reminders) + уведомление со ссылкой на /tasks/[taskId]
```

### Поток записи векторов задач (write-path)

```
POST /api/tasks  |  PATCH /api/tasks/:id (изменено одно из 4 полей)  |  confirm(task.create, !alreadyApplied)
    ↓
коммит основной транзакции в PostgreSQL
    ↓
await ensureTaskEmbedding(task.id)   [best-effort, вне транзакции]
    ├── findEmbeddingSourceById(task.id) → projectName, parentProjectName, title, description, assignee, hash, model
    ├── buildTaskEmbeddingText → computeTaskEmbeddingHash (SHA-256)
    ├── если hasEmbedding && model и hash совпали → выход (0 API-вызовов)
    └── embedText(OPENROUTER_EMBEDING_KEY, 4096) → tasksRepository.setEmbedding (без смены updated_at)
```

---

## 6. Граничные случаи и обработка ошибок

- **Отсутствие `OPENROUTER_EMBEDING_KEY`, таймаут или HTTP-ошибка Embedding API:**
  - на write-path (`POST /api/tasks`, `PATCH /api/tasks/:id`, `confirm()` для `task.create`) ошибка перехватывается внутри `ensureTaskEmbedding`, пишется предупреждение в лог, транзакция создания/обновления задачи не откатывается; вектор дозаполнится при следующем lazy backfill;
  - на поиске (`task-search.service.ts`) при сбое `backfillMissing()` векторная ветка пропускается, а при сбое `embedText()` или cosine-запроса выполняется fallback на текстовую ветку `FTS + pg_trgm` без падения `CommandRun`.
- **Выдуманный или устаревший `taskId` от LLM:** `validateReminderDraft` принимает только `taskId`, присутствующий в списке кандидатов от `retrieve()`. Любой другой UUID сбрасывается в `null`, черновик переходит в `NEEDS_CLARIFICATION` с валидными `target_task`-кандидатами.
- **Отсутствие времени напоминания или невычислимое относительное правило:** если задача выбрана уверенно, но `reminder` пуст либо `computeRemindAt` возвращает `null` (например, `DAY_BEFORE` для задачи без срока или слот уже в прошлом), статус остаётся `PENDING`, а время заполняется правилом `-2 ч` до срока (при наличии `dueDate` + `dueTime` и слоте в будущем) либо `now + 2 ч` с `isApproximate: true` и `usedDefaultTime: true`.
- **Системное напоминание `OVERDUE_3_DAYS`:** игнорируется при определении `operation: "replace"` и не отменяется при подтверждении `reminder.create`.
- **Неактивная задача или архивный проект на этапе `confirm()`:** `findActiveTaskWithProjectById` возвращает `null`, транзакция не создаёт напоминание, API отвечает `400 task_not_active`.
- **Прошедшее время на этапе `confirm()`:** если между созданием черновика и подтверждением момент `remindAt` оказался в прошлом, `computeRemindAt` возвращает `null`, API отвечает `400 reminder_in_past`.
- **Повторный вызов `confirm()` (идемпотентность):** при `status === "APPLIED"` повторной отмены/вставки не происходит — возвращается уже созданное напоминание (или задача через `tasksRepository.findById` без колонки `embedding`).
- **Контекст `<= 15` vs `> 15` задач:** fast-path работает только для `mode: "candidates"`. В `mode: "duplicates"` всегда выполняется отфильтрованный поиск, чтобы не выдавать ложные предупреждения о дублях.
- **Сбой `retrieve()` внутри `reminderCreateHandler`:** исключение перехватывается с логированием, возвращается пустой список кандидатов, после чего `validateReminderDraft` переводит черновик в `NEEDS_CLARIFICATION`.
