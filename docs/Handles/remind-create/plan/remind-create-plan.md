# План реализации ручки `reminder.create` и гибридного поиска задач

## 1. Контекст проекта (что изучить перед началом работы)

Ниже перечислены только те файлы и модули, которые напрямую затрагиваются задачей:

### Backend — `CommandRun`, `AssistantRun`, модели и промпты
- `apps/api/src/features/assistant/models/types.ts` и `apps/api/src/features/assistant/models/registry.ts` — здесь объявлены `AssistantStageKey`, `ModelDefinition`, `MODEL_CATALOG`, `BASE_CASES` и `getPublicModelSettings()`. Нужно понять текущий контракт каталога моделей, чтобы добавить embedding-модель, не сломав публичный ответ настроек.
- `apps/api/src/shared/lib/env.ts` и `apps/api/src/integrations/llm/config.ts` — централизованное чтение env и фабрики конфигов. Важно увидеть, как устроены `getSttConfig()` и `getLlmConfigForModel()`, чтобы по тому же принципу добавить конфиг эмбеддингов (отдельно от `OPENROUTER_API_KEY`).
- `apps/api/src/integrations/llm/openai-compatible-llm.ts` и `apps/api/src/shared/lib/retry.ts` — принятые в проекте паттерны HTTP-вызовов к OpenRouter, ошибок (`AdapterError`, `ConfigError`) и ретраев.
- `apps/api/src/features/assistant/command-run/index.ts`, `model/types.ts`, `model/config.ts`, `model/schemas.ts` — ядро `CommandRun`: `prefetchCommandRunData`, `runCommandRun`, `CommandIntent`, `CommandProposal`, `ActionHandler`, `CommandRunDeps`, `routerOutputSchema`, `COMMAND_PROMPT_NAMES`. Важно обратить внимание, что сейчас `retrieve()` и `propose()` запускаются параллельно, а в `propose()` передаётся пустой массив `[]`, и что `CommandProposal.payload` жёстко типизирован как `TaskCreatePayload`.
- `apps/api/src/features/assistant/command-run/router/index.ts` — `runRouter` и `sanitizeRouterProjects`.
- `apps/api/src/features/assistant/command-run/handlers/registry.ts` и `handlers/task-create/index.ts`, `validate-draft.ts` — эталонный паттерн доменного обработчика (`retrieve`, `propose`, `validateDraft`), сборка системного промпта из `agent_handlers_base` + узкого промпта + `agent_reminder_rules`, а также логика `validateTaskDraft` и `revalidateManualTaskDraft`.
- `apps/api/src/features/assistant/command-run/lib/calendar.ts`, `format-context.ts`, `structured-llm.ts` — переиспользуемые хелперы календаря, форматирования контекста и структурированного LLM-вызова с repair-попыткой.
- `apps/api/src/features/assistant/assistant-run/index.ts` и `model/persist-run.ts` — передача `prefetched`-данных в `runCommandRun`, чтение `projectId` при финализации (`commandRun.proposal?.payload.projectId`), транзакция `finalizeAssistantRun`.
- `apps/api/src/shared/db/seed.ts` и runtime-промпты в `docs/Prompt/` (`AssistantRouter.md`, `AgentHandlersBase.md`, `AgentTaskCreate.md`, `AgentReminderRules.md`) — механизм загрузки промптов из markdown-блоков ```` ```text ```` в таблицу `prompts` с авто-инкрементом `fileVersion`. Важно: файлы в `docs/Prompt/` являются **runtime-входами** сида, а не документацией.

### Backend — БД, задачи, напоминания и `pending_actions`
- `apps/api/src/shared/db/schema/projects.ts` и `apps/api/src/shared/db/schema/search.ts` — текущая схема `tasks` (уже есть GIN-индексы `tasks_search_fts_idx`, `tasks_title_trgm_idx`, `tasks_description_trgm_idx`), `reminders` (`reminderKindEnum`, `isApproximate`, `status`) и `search_embeddings` (справочно: таблица использует `vector(1536)` и `pgvector` уже установлен).
- `apps/api/drizzle/meta/_journal.json` и `apps/api/drizzle/0005_agent_search_and_context_sync.sql` — текущая история миграций (последняя `0009_prompts_content_hash.sql`, `idx: 9`; расширение `vector` и `pg_trgm` уже включены).
- `apps/api/src/entities/task/model/types.ts` и `apps/api/src/entities/task/api/tasks.repository.ts` — контракты задач, `normalizeDbTime`, текущий `findSimilarActiveTasks` (FTS + `pg_trgm` с жёсткими порогами для дублей), CRUD-методы с `.returning()` и `list()`.
- `apps/api/src/entities/reminder/model/config.ts`, `model/types.ts`, `lib/compute-remind-at.ts`, `api/reminders.repository.ts` — `DEFAULT_REMINDER_TIME`, `DEFAULT_REMINDER_TIMEZONE`, `DAY_BEFORE_TODAY_FALLBACK_HOURS`, `normalizeReminderDraft`, `computeRemindAt`, `listPendingByTaskIds`, `applyDraftForNewTask`, `cancelPendingByTaskId`, `create`.
- `apps/api/src/entities/pending-action/model/types.ts` и `api/pending-actions.repository.ts` — контракты `PendingActionCandidate`, `PendingActionRecord`, `confirm()` с блокировкой `FOR UPDATE`, идемпотентностью `APPLIED`, проверками `CANCELLED`/`EXPIRED`/`NEEDS_CLARIFICATION`. Сейчас `confirm()` поддерживает только `actionType === "task.create"`.
- `apps/api/src/app/routes/tasks.routes.ts`, `apps/api/src/app/routes/pending-actions.routes.ts`, `apps/api/src/app/routes/reminders.routes.ts` — точки создания/обновления задач (`POST /api/tasks`, `PATCH /api/tasks/:id`), редактирования и подтверждения черновиков (`PATCH /api/pending-actions/:id`, `POST /api/pending-actions/:id/confirm`), сериализация напоминаний (`serializeReminder`).

### Frontend (`apps/web`)
- `apps/web/src/entities/pending-action/model/types.ts` — сейчас `PendingAction.payload` типизирован строго как `TaskCreatePayload`, а `PatchPendingActionInput` и `ConfirmPendingActionResponse` рассчитаны только на создание задачи.
- `apps/web/src/entities/assistant-run/model/types.ts` и `apps/web/src/entities/audit/model/types.ts` — `AssistantRunStage` и словари подписей стадий/ошибок.
- `apps/web/src/features/pending-action-review/ui/pending-action-card.tsx` и `pending-action-edit-sheet.tsx` — отображение и редактирование черновиков подтверждения на клиенте.

---

## 2. Целевое поведение и ключевые решения

1. **Разделение намерений в роутере:**
   - создание новой задачи (с упоминанием напоминания или без) → `task.create`;
   - добавление/изменение напоминания к **уже существующей** задаче → `reminder.create`;
   - всё остальное → `unknown`.
2. **Новая ручка по паттерну `task.create`:**
   - отдельный обработчик `reminder-create` в `apps/api/src/features/assistant/command-run/handlers/reminder-create/`, зарегистрированный в `ACTION_HANDLERS`.
   - последовательный режим `retrieve → propose` (в отличие от параллельного вызова в `task.create`), чтобы LLM получила найденные задачи-кандидаты **до** формирования черновика.
3. **Общий слой подтверждений (`pending_actions`):**
   - общая сборка `CommandProposal` выносится в переиспользуемый модуль и работает независимо от доменной ручки;
   - `CommandProposal` и контракты `pending_actions` переводятся на union по `actionType`;
   - общая транзакционная обвязка `confirm()` и валидационная обвязка `PATCH` сохраняются в `pending-actions.repository.ts` / `pending-actions.routes.ts`, а доменная логика ветвится по `actionType`.
4. **Продуктовые правила `reminder.create`:**
   - **Замена существующего напоминания (без дублей):** если у выбранной задачи уже есть активное `PENDING`-напоминание (исключая `OVERDUE_3_DAYS`), `reminder.create` **заменяет** его в транзакции `confirm()`. В payload черновика фиксируется режим операции (`create` или `replace`) и данные о заменяемом напоминании; в `assistantSummary` и карточке подтверждения явно сообщается, что напоминание будет заменено (с показом старого и нового времени).
   - **Значение по умолчанию без лишнего `NEEDS_CLARIFICATION`:** если пользователь не назвал дату/время напоминания, статус не переводится в `NEEDS_CLARIFICATION`:
     - при наличии у задачи `dueDate` и `dueTime` — ставится время за `DAY_BEFORE_TODAY_FALLBACK_HOURS` (2 часа) до срока, если итоговый момент в будущем;
     - если срока нет, задан только `dueDate` без `dueTime` или вычисленный слот уже в прошлом — ставится `now + 2 часа` как `CUSTOM` с `isApproximate: true`.
   - **Отсутствие уверенной задачи:** если `taskId` не найден или неоднозначен (0 совпадений или несколько равнозначных кандидатов) — статус **строго `NEEDS_CLARIFICATION`** с `clarificationQuestion` и списком задач-кандидатов в `pending_actions.candidates` для ручного выбора пользователем.
5. **Эмбеддинги и отдельный env-ключ:**
   - используется **`OPENROUTER_EMBEDING_KEY`** (точное имя переменной с одной `D`), **не** `OPENROUTER_API_KEY`;
   - base URL берётся из `OPENROUTER_BASE_URL` (fallback `https://openrouter.ai/api/v1`, как у существующего провайдера `openrouter` в `registry.ts`);
   - модель: **`qwen/qwen3-embedding-8b`** (OpenRouter), полная размерность **4096** (без усечения);
   - модель регистрируется в `apps/api/src/features/assistant/models/registry.ts` (расширение `ModelDefinition.kind` значением `"embedding"`), без поломки публичного контракта `getPublicModelSettings()`.
6. **Хранение векторов в `tasks` (4096 измерений, без HNSW):**
   - в таблицу `tasks` добавляются `embedding vector(4096)`, `embedding_model text`, `embedding_content_hash text` (миграция `0010`);
   - **HNSW-индекс на `tasks.embedding` не создаётся**, так как в `pgvector` жёсткий лимит HNSW — 2000 измерений для `vector` и 4000 для `halfvec`. На целевом объёме (до ~100 активных задач, и вплоть до ~1000) используется точный cosine-поиск (`embedding <=> $queryVector`), дающий 100% recall;
   - для быстрого поиска пропущенных векторов добавляется компактный частичный B-tree индекс по активным задачам (`status = 'IN_PROGRESS'`, `is_active = true`, `embedding IS NULL`);
   - **критичное ограничение:** `vector(4096)` занимает ~16 КБ на строку. Все обычные запросы и `.returning()` в `tasks.repository.ts` (`list`, `findById`, `create`, `update`, `setStatus`) и ответы HTTP API обязаны использовать **явную проекцию колонок без `embedding`**.
7. **Состав текста для векторизации задачи (единый для записи, backfill и совместимости):**
   - нормализованная составная строка из 4 полей: проект (с родительским проектом при наличии), название (`title`), описание (`description`), исполнитель (`assignee`); пустые поля пропускаются без заглушек;
   - `embedding_content_hash` считается как SHA-256 от этой строки — при неизменном хэше и совпадении `embedding_model` повторный запрос к API не выполняется.
8. **Переиспользуемый модуль поиска задач (`entities/task`):**
   - гибридный поиск (`FTS + pg_trgm + Vector + RRF`) и управление векторами выносятся в `apps/api/src/entities/task/`, чтобы ими одинаково пользовались `reminder.create`, поиск дублей в `task.create`, HTTP-роуты `POST/PATCH /api/tasks` и будущие ручки (`task.update`, `task.complete`, `task.cancel`, `task.delete`).
   - **Отдельный cross-encoder `rerank` не добавляется:** на объёме 50–100 задач RRF сжимает выборку до top-15, а финальный отбор выполняет сама LLM `agent_reminder_create` в одном вызове.
9. **Границы объёма (зафиксировано явно):**
   - Таблица `search_embeddings` (`vector(1536)`) в этой задаче **не изменяется и не синхронизируется**: единственным источником векторов задач является `tasks.embedding` (`vector(4096)`).
   - При переименовании проекта или смене его родителя массовый пересчёт `tasks.embedding` в этой задаче **не выполняется**: вектор задачи обновляется при изменении полей самой задачи (`title`, `description`, `assignee`, `projectId`) либо при смене `embedding_model`.
   - Клиент OpenRouter Embeddings API (`POST /api/v1/embeddings`) парсит стандартный `usage` (`prompt_tokens`, `total_tokens`) и опциональный `cost`; если `cost` не пришёл — возвращает `costUsd: null` без ошибки.

---

## 3. Архитектура и границы модулей (FSD)

### Что переиспользуется без дублирования
- `remindersRepository`, `normalizeReminderDraft`, `computeRemindAt` — вся логика нормализации и расчёта `remindAt` с учётом `timezone`.
- `userSettingsRepository.getTimezone()` — таймзона пользователя для промптов, дефолтов и `confirm()`.
- `buildCalendar`, `formatCalendarForPrompt`, `formatRecentContextForPrompt`, `callStructuredLlm` — общие утилиты `command-run/lib/`.
- `ACTION_HANDLERS`, `runRouter`, `prefetchCommandRunData`, `finalizeAssistantRun` — существующий контур `CommandRun` / `AssistantRun`.
- `promptsRepository` и `upsertPromptWithAutoVersion` в `seed.ts` — хранение и авто-версионирование нового runtime-промпта.
- `tasks_search_fts_idx`, `tasks_title_trgm_idx`, `tasks_description_trgm_idx` — уже существующие в БД индексы для текстовой ветки гибридного поиска.

### Куда встраивается новая логика
- **Интеграция эмбеддингов** — `apps/api/src/integrations/embeddings/`:
  - отдельный файл конфига (реэкспорт `getEmbeddingConfig` и типов конфига из `shared/lib/env.ts`, по аналогии с `integrations/llm/config.ts`);
  - HTTP-клиент OpenRouter Embeddings API (одиночный и батчевый запрос `input: string[]`, 4096 измерений, авторизация строго через **`OPENROUTER_EMBEDING_KEY`**, таймаут и ретраи через `shared/lib/retry.ts`, ошибки через `AdapterError` / `ConfigError`).
- **Переиспользуемые эмбеддинги и гибридный поиск задач** — `apps/api/src/entities/task/`:
  - `lib/` — чистые функции: построение составного текста из 4 полей + SHA-256 хэш, и чистый Reciprocal Rank Fusion (`k = 60`) с опциональным мягким бустом по `projectId`.
  - `api/task-embeddings.service.ts` — оркестрация записи вектора конкретной задачи и батчевого lazy backfill активных задач без вектора / со старой `embedding_model` (best-effort).
  - `api/task-search.service.ts` — единая точка гибридного поиска активных задач с режимами:
    - `candidates` (для `reminder.create` и будущих ручек изменения задач): широкий поиск по **всем** активным задачам (без архивных проектов/подпроектов), `projectId` от роутера используется только как мягкий буст в RRF, возврат top-15;
    - `duplicates` (для `task.create`): переиспользование готовых `tasks.embedding` с сохранением жёсткого фильтра дублей, чтобы не плодить ложные предупреждения.
  - `api/tasks.repository.ts` — остаётся единственным SQL-слоем над `tasks`: явные проекции колонок без `embedding`, методы чтения полей для эмбеддинга (с именем проекта и родителя), выборки активных задач с отсутствующим/устаревшим вектором, записи вектора и двух веток поиска (векторный cosine-поиск и текстовый FTS + `pg_trgm`).
- **Общая сборка черновиков подтверждения** — `apps/api/src/features/assistant/command-run/lib/`:
  - общая функция формирования `CommandProposal` (расчёт `expiresAt = now + 12ч`, присвоение `actionType`, `status`, `candidates`, `clarificationQuestion`, `assistantSummary`). Используется и в `task-create`, и в `reminder-create`.
- **Обработчик `reminder.create`** — `apps/api/src/features/assistant/command-run/handlers/reminder-create/`:
  - по той же структуре, что `handlers/task-create/` (`index.ts` с `retrieve` / `propose` / `validateDraft` и выделенная логика валидации/ревалидации черновика).
- **Диспетчеризация подтверждений и ручных правок по `actionType`**:
  - `pending-actions.repository.ts` сохраняет единый вход `confirm()` с блокировкой `FOR UPDATE` и общими проверками статуса/TTL/идемпотентности, но применяет доменную мутацию по `actionType` (`task.create` vs `reminder.create`);
  - `pending-actions.routes.ts` аналогично ветвит `PATCH /api/pending-actions/:id` по `actionType`.

### Организация кода, типов, конфигурации и комментариев
- **Типы и интерфейсы:** выносить в существующие файлы типов (`entities/task/model/types.ts`, `entities/pending-action/model/types.ts`, `features/assistant/command-run/model/types.ts`, `features/assistant/models/types.ts`, `apps/web/src/entities/pending-action/model/types.ts`, `apps/web/src/entities/assistant-run/model/types.ts`, `apps/web/src/entities/audit/model/types.ts`). Не размазывать крупные контракты по файлам реализации.
- **Конфигурация:** константы (имя embedding-модели, размерность `4096`, `RRF k`, лимит `top-15` / `top-20`, величина мягкого буста по `projectId`, дефолт `+2 ч` / `-2 ч`, таймаут и ретраи embedding API, LLM overrides для `reminderCreate`, `COMMAND_PROMPT_NAMES`) хранить в `config`-файлах (`shared/lib/env.ts`, `integrations/embeddings/config.ts`, `features/assistant/command-run/model/config.ts`, `entities/reminder/model/config.ts`), отдельно от бизнес-логики.
- **Комментарии:** добавлять только для важных и неочевидных решений (почему используется `OPENROUTER_EMBEDING_KEY` вместо `OPENROUTER_API_KEY`, почему нет HNSW на `vector(4096)`, почему `embedding` не должен попадать в общие проекции `tasks`, почему запись вектора в `confirm()` идёт после коммита транзакции, правило замены активного напоминания и дефолт `2 ч`). Не комментировать очевидные действия и не дублировать код словами.

---

## 4. Основные потоки (flows)

### 4.1. Миграция и конфиг эмбеддингов
1. **Миграция `0010_tasks_embedding.sql`:** зарегистрировать в `apps/api/drizzle/meta/_journal.json` (`idx: 10`), синхронизировать с `apps/api/src/shared/db/schema/projects.ts`:
   - добавить в `tasks` nullable-колонки `embedding` (`vector(4096)`), `embedding_model` (`text`), `embedding_content_hash` (`text`);
   - добавить частичный B-tree индекс для активных задач без вектора;
   - HNSW-индекс не добавлять; существующие строки не модифицировать (они останутся с `embedding = NULL` и дозаполнятся через lazy backfill).
2. **Чтение ключа и выбор модели:**
   - `getEmbeddingConfig()` в `shared/lib/env.ts` читает `OPENROUTER_EMBEDING_KEY` (при отсутствии — `ConfigError`), `OPENROUTER_BASE_URL` (fallback `https://openrouter.ai/api/v1`), модель `qwen/qwen3-embedding-8b` из `MODEL_CATALOG`, ожидаемую размерность `4096`, таймаут и число ретраев;
   - LLM-шаги и STT продолжают использовать `OPENROUTER_API_KEY` без изменений.

### 4.2. Write-path: расчёт и сохранение векторов при записи задачи
Вектора задач считаются и сохраняются **при добавлении/обновлении задачи**, а не при каждом поисковом запросе.

1. **Ручное создание (`POST /api/tasks`):**
   - выполняется текущая транзакция создания задачи (и опционального напоминания);
   - **после коммита транзакции** вызывается `ensureTaskEmbedding(task.id)` в режиме best-effort;
   - на выходе задачи в HTTP-ответе поле `embedding` отсутствует.
2. **Создание через агента (`POST /api/pending-actions/:id/confirm` для `task.create`):**
   - внутри транзакции создаются `tasks` (+ опционально `reminders`) и фиксируется `APPLIED` (сетевой запрос к OpenRouter **не должен** выполняться внутри `FOR UPDATE` транзакции);
   - **после успешного коммита** (и только когда `alreadyApplied === false`) вызывается `ensureTaskEmbedding(createdTask.id)` в режиме best-effort.
3. **Обновление задачи (`PATCH /api/tasks/:id`):**
   - после коммита проверяется, менялись ли `title`, `description`, `assignee` или `projectId`;
   - если ни одно из этих полей не изменилось (например, правили только `dueDate`, `dueTime`, `priority` или `status`) — embedding API не вызывается;
   - если изменилось — `ensureTaskEmbedding(updated.id)` читает задачу с именем проекта и родительского проекта, строит составной текст и хэш, сверяет с `embedding_content_hash` + `embedding_model` в БД и при отличии пересчитывает и сохраняет вектор.
4. **Обработка сбоев на записи:** ошибка/таймаут embedding API или отсутствие ответа не откатывают и не ломают создание/обновление задачи — пишется предупреждение в лог, а вектор дозаполнится при следующем поиске (flow 4.3).

### 4.3. Lazy backfill (самовосстановление перед векторным поиском)
Вход: вызов `backfillMissingActiveTaskEmbeddings()` внутри `task-search.service.ts` перед выполнением векторного запроса.

1. Выбрать активные задачи (`status = 'IN_PROGRESS'`, `is_active = true`, без архивных проектов и их архивных подпроектов), у которых `embedding IS NULL` либо `embedding_model` отличается от текущей модели.
2. Если таких задач нет — немедленно завершиться (0 API-вызовов).
3. Если есть — построить для каждой составной текст из 4 полей и хэш, отправить **один батчевый запрос** к embedding-клиенту (`input: string[]`, 4096 измерений), провалидировать длину каждого полученного вектора и сохранить результаты в `tasks` (`embedding`, `embedding_model`, `embedding_content_hash`).
4. При ошибке запроса / таймауте / `ConfigError` — не прерывать пользовательскую команду, записать предупреждение в лог и вернуть сигнал, по которому `task-search.service.ts` переключится на fallback `FTS + pg_trgm`.

### 4.4. Гибридный поиск задач (`task-search.service.ts`)
Вход: `{ query, mode: "candidates" | "duplicates", projectId?, projectIds?, limit? }`.
Выход: ранжированный список задач (с `id`, `projectId`, `projectName`, `parentProjectId`, `parentProjectName`, `title`, `description`, `assignee`, `dueDate`, `dueTime`, `status`, `score`, `searchSource` при необходимости). Поле `embedding` наружу не отдаётся.

1. **Определение области поиска:**
   - для `mode: "candidates"` — **все** активные задачи (`IN_PROGRESS`, `is_active = true`, без архивных проектов и подпроектов). `projectId` от роутера передаётся только для мягкого буста в RRF, **не** как `WHERE project_id = ...`;
   - для `mode: "duplicates"` — используется существующий скоуп поиска дублей из `task.create`.
2. **Подготовка векторов:** вызвать lazy backfill (flow 4.3).
3. **Параллельное получение двух списков кандидатов:**
   - **Vector branch** (если backfill не упал): посчитать **1 вектор** для строки `query` и выполнить точный cosine-поиск (`<=>`) по готовым `tasks.embedding` в указанной области (top-20);
   - **Text branch:** выполнить поиск по `FTS (russian)` + `pg_trgm` по `tasks` (для `candidates` — мягкий recall, без жёсткого порога `FTS_MIN_TRGM_OVERLAP = 0.3` и низкого `minTrgmSimilarity`, чтобы находились короткие запросы вроде «счёт» или фамилии; для `duplicates` — сохранить строгие пороги, чтобы не генерировать ложные предупреждения).
4. **Слияние через RRF (`k = 60`):**
   - объединить оба списка по `taskId` с вкладом позиции в каждом списке;
   - для `candidates` добавить небольшой мягкий буст, если `task.projectId` совпадает с `projectId` из роутера (или входит в `projectCandidates`);
   - отсортировать по итоговому RRF-score, обрезать до `limit` (для `reminder.create` — `15`, для `task.create` — существующий `SIMILAR_TASKS_LIMIT`).
5. **Fallback:** если embedding API недоступен (на этапе backfill или векторизации запроса) — вернуть отранжированный результат только текстовой ветки `FTS + pg_trgm`, не прерывая пайплайн `CommandRun`.
6. **Интеграция в `task.create`:** заменить прямой вызов `tasksRepository.findSimilarActiveTasks` в `handlers/task-create/index.ts` на вызов `task-search.service.ts` в режиме `duplicates`. Вектора существующих задач при этом **никогда** не пересчитываются заново (используются сохранённые в БД).

### 4.5. Выполнение команды `reminder.create` в `CommandRun`
1. **Prefetch и промпты:**
   - добавить `reminderCreate: "agent_reminder_create"` в `COMMAND_PROMPT_NAMES`, догружать в `prefetchCommandRunData`;
   - зарегистрировать `reminder.create` в `ASSISTANT_TOOLS` и `agent_reminder_create` в `managedPrompts` в `apps/api/src/shared/db/seed.ts`;
   - обновить `docs/Prompt/AssistantRouter.md` (развести `task.create` и `reminder.create`) и создать `docs/Prompt/AgentReminderCreate.md` (узкие правила выбора `taskId` из списка кандидатов + схема ответа без дублирования `agent_handlers_base` и `agent_reminder_rules`).
2. **Router (`routing`):**
   - расширить `CommandIntent` и `routerOutputSchema` значением `"reminder.create"`;
   - роутер возвращает `{ intent, projectId, projectCandidates, searchKeywords }`. Для `reminder.create` `searchKeywords` содержит краткое описание искомой задачи (без слов «напомни», дат и времени).
3. **Последовательный вызов и ленивое самовосстановление в `runCommandRun`:**
   - добавить в `ActionHandler` явный признак порядка выполнения (например, параллельный для `task.create` и последовательный `retrieve → propose` для `reminder.create`);
   - для `reminder.create`: сначала стадия `proposing` + вызов `retrieve(context)` → `task-search.service.ts` (`mode: "candidates"`, `query = router.searchKeywords || textAfter`, мягкий буст по `router.projectId`/`projectCandidates`, `limit = 15`);
   - **ленивое самовосстановление внутри `reminder.create`:** при входе в `retrieve()` обязательно выполняется `backfillMissingActiveTaskEmbeddings()` (flow 4.3): все активные задачи с `embedding IS NULL` или устаревшей `embedding_model` батчем дозаполняются и сохраняются в `tasks` прямо перед cosine-поиском; при сбое/таймауте embedding API или `ConfigError` пайплайн не падает — логируется предупреждение и выполняется fallback на `FTS + pg_trgm` (и при повторных сбоях на стороне `tasks` следующие запросы снова попытаются дозаполнить недостающие вектора);
   - если найдены задачи-кандидаты, одним батчевым запросом через `remindersRepository.listPendingByTaskIds` подтянуть их текущие активные `PENDING`-напоминания (без `OVERDUE_3_DAYS`), чтобы показать их в `propose()` и `validateDraft()`.
4. **Propose (`agent_reminder_create` LLM):**
   - собрать системный промпт из `agent_handlers_base` + `agent_reminder_create` + `agent_reminder_rules`;
   - сформировать user-сообщение: контекст диалога, текущее локальное время (`HH:mm` + `timezone`), мини-календарь на 14 дней, нумерованный/структурированный список найденных кандидатов (с `id`, `title`, `description`, `projectName`, `parentProjectName`, `dueDate`, `dueTime`, `assignee`, текущее `PENDING`-напоминание если есть), текст запроса;
   - вызвать `callStructuredLlm` с отдельной Zod-схемой ответа (`taskId | null`, `candidateTaskIds[]`, `clarificationQuestion | null`, `reminder` из переиспользуемой `reminderDraftLlmSchema`);
   - стоимость записать в `costs.reminderCreate` (расширить `AssistantStageKey` в `models/types.ts`).
5. **Детерминированная валидация (`validateDraft`):**
   - **Проверка `taskId`:** принять `draft.taskId`, только если он присутствует в списке активных кандидатов, возвращённых `retrieve()`. Любой отсутствующий/выдуманный UUID сбрасывается в `null`.
   - **Ветка A — `taskId === null`:**
     - `status = "NEEDS_CLARIFICATION"`;
     - `clarificationQuestion` берётся из ответа LLM либо генерируется детерминированный вопрос с просьбой выбрать задачу;
     - в `candidates` складываются до разумного лимита кандидаты из `draft.candidateTaskIds` (если валидны) или верхние кандидаты из `retrieve()` в новом варианте discriminated union (`kind: "target_task"` с `taskId`, `projectId`, `projectName`, `parentProjectName`, `title`, `dueDate`, `dueTime`, `score`, `existingRemindAt`).
   - **Ветка B — `taskId` валиден:**
     - `status = "PENDING"` (отсутствие времени напоминания **не** переводит в `NEEDS_CLARIFICATION`);
     - **Расчёт черновика напоминания:**
       1. нормализовать `draft.reminder` через `normalizeReminderDraft`;
       2. если `reminder` не задан (или `NONE`), сформировать дефолт: при наличии у задачи `dueDate` + `dueTime` — за `2 часа` до срока (`CUSTOM` с `remindAt`, если `> now`); иначе (или если вычисленный момент `<= now`) — `now + 2 ч` (`CUSTOM`, `isApproximate: true`);
       3. если `reminder` задан, но `computeRemindAt` относительно задачи возвращает `null` (например, `DAY_BEFORE` для задачи без `dueDate` или слот уже в прошлом) — применить тот же fallback `now + 2 ч` (`CUSTOM`, `isApproximate: true`), чтобы сохранить валидный черновик без блокировки подтверждения (зафиксировав рассчитанный `remindAt` / пометку для карточки).
     - **Определение `operation` (`create` vs `replace`):** проверить, есть ли у задачи активное `PENDING`-напоминание с `kind !== "OVERDUE_3_DAYS"`; при наличии заполнить `operation: "replace"`, `existingReminderId`, `existingRemindAt`, иначе `operation: "create"`.
     - **Сборка предложения:** вызвать общую фабрику `CommandProposal` (`expiresAt = now + 12 ч`). В `assistantSummary` при `operation === "replace"` явно указать, что существующее напоминание будет заменено (старое → новое время).
6. **Общая адаптивная финализация `AssistantRun`:**
   - `finalizeAssistantRun` в `apps/api/src/features/assistant/assistant-run/model/persist-run.ts` остаётся **единой общей точкой** финализации для всех ручек (`DONE`, списание биллинга через `billingRepository.chargeRunCostDelta`, создание `pending_actions`, запись пары реплик `USER` + `ASSISTANT` в `assistant_context`, архивация окна контекста);
   - в `apps/api/src/features/assistant/assistant-run/index.ts` заменить прямое обращение `commandRun.proposal?.payload.projectId` на адаптивный хелпер по `actionType`, формирующий метаданные для `assistant_context` (`USER` и `ASSISTANT`):
     - для `task.create` — текущие метаданные (`intent`, `actionType`, `status`, `projectId`);
     - для `reminder.create` — адаптированные метаданные (`intent`, `actionType`, `status`, `projectId` целевой задачи или роутера, `taskId`, `operation: "create" | "replace"`, `existingReminderId` при замене);
   - `finalizeAssistantRun` принимает готовые `userContextMetadata` / `assistantContextMetadata` (или объект метаданных из хендлера/хелпера), не зашивая поля конкретной ручки внутрь `persist-run.ts`.

### 4.6. Ручное редактирование и подтверждение (`pending_actions`)
1. **`PATCH /api/pending-actions/:id`:**
   - оставить общие проверки UUID, существования, истечения срока (`EXPIRED`), редактируемости (`PENDING`/`NEEDS_CLARIFICATION`);
   - ветвить валидацию по `existing.actionType`:
     - `task.create` → текущий `revalidateManualTaskDraft`;
     - `reminder.create` → принять `{ taskId?, reminder? }`, проверить существование и активность задачи (`isActive = true`, `status = 'IN_PROGRESS'`, не архивный проект), подтянуть текущее `PENDING`-напоминание (`kind !== "OVERDUE_3_DAYS"`), заново определить `operation` (`create`/`replace`), пересчитать черновик (при валидной задаче перевести в `PENDING`).
2. **`POST /api/pending-actions/:id/confirm`:**
   - в `pendingActionsRepository.confirm()` сохранить общие `FOR UPDATE`, проверку `APPLIED` (идемпотентность), `CANCELLED`, `EXPIRED`, `NEEDS_CLARIFICATION`;
   - ветвить доменное применение по `locked.actionType`:
     - **`task.create`:** прежняя транзакционная запись `tasks + reminders`, а **после коммита** (если `!alreadyApplied`) — best-effort `ensureTaskEmbedding(createdTask.id)`;
     - **`reminder.create`:** внутри транзакции проверить, что `taskId` активен (`isActive = true`, `status = 'IN_PROGRESS'`), вычислить итоговый `remindAt` через `computeRemindAt` в `timezone` (если прошло — вернуть `400 reminder_in_past`); найти активные `PENDING`-напоминания задачи с `kind !== "OVERDUE_3_DAYS"`, **отменить их (`CANCELLED`)** и создать новое `PENDING`-напоминание (либо атомарно заменить существующее без создания дубля); перевести `pending_action` в `APPLIED` с `resultEntityId = reminder.id`. При повторном вызове `confirm()` вернуть уже созданное напоминание без дубля.

### 4.7. Фронтенд (`apps/web`)
1. **Типы и подписи:**
   - расширить `AssistantRunStage` / словари стадий (`apps/web/src/entities/assistant-run/model/types.ts`, `audit/model/types.ts`), при необходимости добавить подпись для `proposing` без жёсткой привязки к слову «задача» (например, «Подготовка действия…»);
   - обновить `apps/web/src/entities/pending-action/model/types.ts`: union `PendingAction` / `PendingActionPayload` по `actionType` (`task.create` vs `reminder.create`), новый вариант кандидата `target_task`, расширить `PatchPendingActionInput` и `ConfirmPendingActionResponse`.
2. **Карточка подтверждения (`pending-action-card.tsx`) и переход к полной задаче:**
   - ветвить рендер по `pendingAction.actionType === "reminder.create"`:
     - при `NEEDS_CLARIFICATION` показать вопрос и кликабельные варианты задач из `candidates` (`kind === "target_task"`), выбор отправляет `PATCH /api/pending-actions/:id` с `taskId`;
     - показать выбранную задачу (проект/подпроект, название, срок) и новое время напоминания;
     - при `operation === "replace"` явно выделить предупреждение/пометку о замене существующего напоминания (старое время → новое время);
     - **при нажатии на задачу (или после подтверждения, по тому же паттерну, что и у задач)** открывается полная страница задачи с редактированием (`/tasks/[taskId]`), без отдельной урезанной страницы напоминания.
3. **Редактирование (`pending-action-edit-sheet.tsx`):**
   - для `reminder.create` показывать выбор задачи (из кандидатов и/или списка активных задач в `useTaskStore`) и существующие контролы выбора типа/даты/времени напоминания;
   - после успешного `confirm()` для `reminder.create` обновить напоминания задачи в `useTaskStore` (через существующий `setTaskReminders` или `invalidateSyncMeta`).

---

## 5. План выполнения по шагам

1. **Конфиг и клиент эмбеддингов:** расширить `MODEL_CATALOG` (`qwen/qwen3-embedding-8b`, `kind: "embedding"`), добавить `getEmbeddingConfig()` в `shared/lib/env.ts` (ключ **`OPENROUTER_EMBEDING_KEY`**), создать `apps/api/src/integrations/embeddings/`.
2. **Миграция `0010_tasks_embedding.sql`:** обновить `schema/projects.ts` (`embedding vector(4096)`, `embedding_model`, `embedding_content_hash`, частичный индекс для `embedding IS NULL`), зарегистрировать в `_journal.json`, применить миграцию, перевести все обычные запросы `tasks.repository.ts` на явную проекцию без `embedding`.
3. **Переиспользуемый модуль поиска и эмбеддингов в `entities/task`:** реализовать `lib/task-embedding-text.ts`, `lib/rrf.ts`, методы репозитория (`setEmbedding`, поиск без вектора, cosine-поиск, мягкий FTS+trgm поиск), `task-embeddings.service.ts` и `task-search.service.ts`.
4. **Подключение write-path и `task.create`:** встроить `ensureTaskEmbedding` (после коммита, best-effort) в `POST /api/tasks`, `PATCH /api/tasks/:id` и post-commit ветку `confirm()` для `task.create`; перевести `task.create` `retrieve()` на `task-search.service.ts` (`mode: "duplicates"`).
5. **Общий слой `pending_actions` и типы `command-run`:** вынести общую сборку `CommandProposal`, перевести контракты на discriminated union по `actionType`, добавить диспетчеризацию по `actionType` в `confirm()` и `PATCH /api/pending-actions/:id` с обработчиком замены/создания напоминания.
6. **Роутер, runtime-промпты и `reminder-create`:** обновить `AssistantRouter.md`, создать `AgentReminderCreate.md`, зарегистрировать в `seed.ts` и `COMMAND_PROMPT_NAMES`, расширить `CommandIntent` и `AssistantStageKey`, добавить последовательный режим `retrieve → propose` в `runCommandRun`, реализовать `handlers/reminder-create/`, обновить `assistant-run/index.ts`.
7. **Фронтенд:** обновить типы `pending-action` и подписей стадий, поддержать отображение/замену/выбор задачи-кандидата и редактирование `reminder.create` в `pending-action-card.tsx` и `pending-action-edit-sheet.tsx`, синхронизацию `useTaskStore` после `confirm()`.

---

## 6. Минимальные проверки (тестирование)

Без развёртывания дополнительной тестовой инфраструктуры — точечные проверки существующим `vitest run` и `typecheck`:

1. **Эмбеддинги и хэш:** неизменный составной текст (4 поля) даёт тот же хэш и не вызывает пересчёт; `tasks.repository` не возвращает поле `embedding` в обычных методах.
2. **Lazy backfill и самовосстановление (в `task.create` и `reminder.create`):** активная задача с `embedding = NULL` или устаревшей `embedding_model` дозаполняется батчем перед поиском и сохраняется в `tasks`; при сбое embedding API или `ConfigError` оба сценария деградируют на `FTS + pg_trgm` без падения ручки.
3. **Гибридный поиск / RRF:** `projectId` работает как мягкий буст, а не жёсткий фильтр (задача из другого проекта всё равно находится); архивные проекты и их подпроекты исключены.
4. **Роутер и `reminderCreateHandler`:**
   - разделение `task.create` (новая задача + напоминание) vs `reminder.create` (напоминание к существующей задаче);
   - 1 уверенный матч без времени напоминания → `PENDING` с дефолтом (`-2 ч` до срока или `+2 ч` от `now`);
   - 1 уверенный матч при существующем `PENDING`-напоминании → `operation: "replace"` с данными старого напоминания;
   - 0 матчей или неоднозначность, а также галлюцинированный `taskId` от LLM → строго `NEEDS_CLARIFICATION` с кандидатами.
5. **`confirm()` для `reminder.create`:** заменяет существующее `PENDING`-напоминание без создания дубля, идемпотентен при повторном вызове, возвращает ошибку для неактивной задачи.
6. **Финальная проверка:** `typecheck` и `vitest run` в `apps/api` (и `typecheck` в `apps/web`).
