# First Agent Hand — план реализации первой ручки AI-агента (`task.create`)

**Статус:** план реализации для отдельного агента/разработчика, не реализовано.  
**Область:** минимальный вертикальный срез оркестрации внутри `AssistantRun` — классификация запроса, определение проекта, поиск похожих задач и подготовка черновика `pending_action` для создания одной задачи (`task.create`).  
**База данных:** вся целевая схема (17 таблиц, `pending_actions`, расширенный `assistant_context`, `projects.profile`, `tasks.date_approximate`, `search_embeddings`, расширения `vector` и `pg_trgm`, FTS/trgm GIN-индексы) **уже синхронизирована с БД и Drizzle-схемой**. Дополнительные SQL-миграции в рамках этой задачи не требуются.

---

## 0. Что должно получиться

Кратко, что утверждено и должно быть реализовано в первом срезе («протаптываем тропинку» под дальнейшее расширение на 19 инструментов):

- Внутри существующего `AssistantRun` после `VoiceRun → ValidationRun` добавляется второй крупный этап — **`CommandRun`** (подготовка структурированных данных без прямой записи бизнес-сущностей в БД).
- Создание записи в `pending_actions` и фиксация диалогового контекста выносятся в отдельный финальный этап **`saving → done`** (внутри одной транзакции с переводом `assistant_runs` в `DONE`).
- Стадии `AssistantRunStage` остаются крупными: `stt → validation → routing → proposing → saving → done`.
- В `CommandRun` работают два узких LLM-шага и детерминированный код между ними:
  1. **Промпт #1 — Router (`assistant_router`):** определяет `intent` (`task.create | unknown`), выбирает проект из активных `projects` (по `name` + `profile`) и выделяет `searchKeywords`.
  2. **Retrieval (код + PostgreSQL, без LLM):** валидирует `projectId` и ищет похожие активные задачи (`tasks`, `status = 'IN_PROGRESS'`, `is_active = true`) через FTS (`russian`) + `pg_trgm` для мягкого предупреждения о дублях.
  3. **Промпт #2 — Domain Handler `task.create` (`agent_task_create`):** получает узкий промпт только под создание 1 задачи, мини-календарь на 14 дней (`Europe/Moscow`), выбранный проект и похожие задачи, и возвращает строгий JSON черновика задачи.
  4. **Детерминированный валидатор `validateTaskDraft()` (код, без LLM):** проверяет формат даты/времени (время не выдумывается), валидность `projectId`, собирает `missingFields`, мягкие `warnings` по дублям и определяет статус черновика (`PENDING` или `NEEDS_CLARIFICATION`).
- **Объём v1:** 1 задача на 1 запрос; при `intent = unknown` запись в `pending_actions` не создаётся, прогон завершается в `DONE`; полный цикл уточнений и голосовое дозаполнение (`clarification`) в v1 **не реализуются** (недостающие поля пользователь пока дозаполняет вручную).
- **Срок жизни `pending_actions` (`expires_at`):** максимум **12 часов** от момента создания (карточка рассчитана на быстрое подтверждение).
- **Модели для `CommandRun`:** отдельная LLM-цепочка с поддержкой per-model `provider` routing (`order`, `allow_fallbacks: false`), приоритет: новый DeepSeek (`DS_1214`) → старый DeepSeek (`DS_1017`) → `GLM` (опционально `MISTRAL_FLASH`; `MISTRAL_NANO` пока не используется).
- **Расширяемость:** обработчики действий регистрируются через единый реестр `ACTION_HANDLERS`, чтобы следующие инструменты (`task.update`, `project.add_information`, `project.search`, `clarification` и др.) и массив `tasks[]` добавлялись новыми модулями без переписывания ядра оркестратора.
- Подтверждение/отмена (`POST /api/pending-actions/:id/confirm`, `/cancel`) в этот срез не входят.

---

## 1. Контекст проекта: что изучить перед работой

Ниже перечислены только те файлы и модули, которые непосредственно относятся к задаче.

### 1.1. Оркестратор `AssistantRun` и персистентность

- `apps/api/src/features/assistant/assistant-run/index.ts` — `executeAssistantRun`, `runAssistantRun`, `enqueueAssistantRun`. Единственная точка координации пайплайна и записи прогресса в БД. Сейчас поток заканчивается после `persistValidationResult` → `finalizeAssistantRun`. Сюда встраивается вызов `CommandRun` и передача подготовленного `pending_action` в этап `saving`.
- `apps/api/src/features/assistant/assistant-run/model/persist-run.ts` — `persistSpeechToTextResult`, `persistValidationResult`, `finalizeAssistantRun`. Показывает принятый в проекте паттерн: инкрементальные `withDbRetry`-обновления и одна финальная транзакция (`UPDATE assistant_runs → DONE` + запись в `assistant_context` + архивация окна). Сюда добавляются промежуточные обновления стадий и вставка `pending_action` + двух реплик `assistant_context` (`USER` и `ASSISTANT`).
- `apps/api/src/features/assistant/assistant-run/model/process-run.ts` — `getMainAssistantOrThrow`, `createProcessingRunOrThrow`, `createProcessingRunRecordOrThrow`, `safeFailRun`. Использовать существующий `safeFailRun` (меняет только `status = FAILED` и `error`, сохраняя уже накопленный `stage` и `costs`).
- `apps/api/src/features/assistant/assistant-run/model/config.ts` — `ASSISTANT_KEY`, `ASSISTANT_RUN_SOURCE`, `ASSISTANT_RUN_STAGE`. Здесь расширяется карта стадий.
- `apps/api/src/features/assistant/assistant-run/model/types.ts` — типы входов персистентности и `AssistantRunResult`.

### 1.2. Схема БД и существующие сущности (`entities/`)

- `apps/api/src/shared/db/schema/assistant.ts` — таблицы `assistants`, `assistantRuns`, `pendingActions`, `assistantContext` и enum-ы `pendingActionStatusEnum`, `assistantContextRoleEnum`. Обратить внимание на:
  - `pendingActions.candidates` (`jsonb`, `notNull`, default `'[]'::jsonb`);
  - уникальный частичный индекс `assistant_context_run_unique_idx` на `(run_id, role) WHERE run_id IS NOT NULL` — позволяет идемпотентно писать в один run и `USER`, и `ASSISTANT` реплику;
  - `assistants.contextTtlMinutes` (`0` = память диалога выключена).
- `apps/api/src/shared/db/schema/projects.ts` — таблицы `projects` (`profile`, `isActive`, `archivedAt`) и `tasks` (`projectId NOT NULL`, `dueDate`, `dueTime`, `dateApproximate`, `priority`, `status`, `isActive`, GIN-индексы `tasks_search_fts_idx`, `tasks_title_trgm_idx`, `tasks_description_trgm_idx`).
- `apps/api/src/entities/assistant-run/model/types.ts` и `apps/api/src/entities/assistant-run/api/assistant-runs.repository.ts` — `AssistantRunStage`, `updateAfterValidation` (сейчас жёстко ставит `stage: "saving"` — нужно перевести на следующий этап `routing` и добавить метод обновления стадии/стоимостей перед `proposing`/`saving`).
- `apps/api/src/entities/assistant-context/api/assistant-context.repository.ts`, `model/types.ts`, `model/window.ts` — `insertInContext`, `listWindowIds`, `archiveOutsideWindow`, `CONTEXT_WINDOW_LIMIT = 20`. Сейчас `insertInContext` принимает только `{ assistantId, runId, text }` (без `role`, `pendingActionId`, `metadata`), а чтения окна с учётом `context_ttl_minutes` ещё нет.
- `apps/api/src/entities/prompt/api/prompts.repository.ts` и `apps/api/src/shared/db/seed.ts` — `promptsRepository.getByName`, `upsertPromptWithAutoVersion`, `ASSISTANT_TOOLS`. Показывает, как в проекте хранятся, загружаются и авто-версионируются промпты.

### 1.3. Модели, LLM-адаптер и паттерн этапа `ValidationRun`

- `apps/api/src/features/assistant/models/registry.ts` — `MODEL_PROVIDERS`, `MODEL_CATALOG`, `ModelCase`, `BASE_CASES`, `STT_CHAIN`, `getPublicModelSettings()`. Единая точка конфигурации моделей и fallback-цепочек.
- `apps/api/src/features/assistant/models/types.ts` — `LlmUsage`, `AssistantStageKey` (сейчас `"speechToText" | "validationRun"`), `AssistantCostBreakdown`, `PipelineStats`.
- `apps/api/src/integrations/llm/openai-compatible-llm.ts` и `apps/api/src/shared/lib/env.ts` — `chatCompletion`, `chatCompletionWithFallback`, `getLlmConfigForModel`, `LlmConfig`. Показывает, как выполняются SSE-запросы, собирается `usage.costUsd` и работает fallback по массиву `ModelDefinition[]`. Сейчас в body запроса не передаётся поле `provider` (routing-предпочтения провайдеров) — сравнить с тем, как `provider` передаётся в `apps/api/src/integrations/stt/whisper-stt.ts` (`buildSttProviderPreference`).
- `apps/api/src/features/assistant/voice-input/validation-run/index.ts` и `types.ts` — эталон архитектуры внутреннего пайплайна в этом проекте: чистая функция с инъекцией зависимостей (`deps`), без прямых записей в `assistant_runs`, возвращающая структурированный результат с `costs` и `pipelineStats`.
- `apps/api/src/shared/lib/errors.ts` и `apps/api/src/shared/lib/retry.ts` — `AppError`, `ConfigError`, `AdapterError`, `withRetry`, `withDbRetry`.
- `apps/api/package.json` — подтверждает, что `zod` (`^3.25.76`), `drizzle-orm`, `vitest` уже установлены.

### 1.4. Потребители стадий на фронте и существующие тесты

- `apps/web/src/entities/assistant-run/model/types.ts` — `AssistantRunStage` и `RUN_STAGE_LABELS` (используется на странице `/agent`).
- `apps/web/src/entities/audit/model/types.ts` и `apps/web/src/entities/audit/lib/assistant-runs-api.ts` — дублирующее определение `AssistantRunStage` и `STAGE_LABELS` для экрана аудита.
- `apps/api/tests/assistant-run-persistence.test.ts`, `apps/api/tests/assistant-runs-repository.test.ts`, `apps/api/tests/claudehub-llm.test.ts` — текущие unit-тесты, которые затронет расширение `AssistantRunStage`, `AssistantCostBreakdown` и `executeAssistantRun`.

---

## 2. Неопределённости, требующие подтверждения до финализации

Следующие моменты нельзя вывести из текущего кода репозитория — исполнитель не должен додумывать их самостоятельно, их нужно уточнить у владельца проекта перед финальным подключением:

1. **Точные строковые model IDs и `providerId` для новой LLM-цепочки:**
   - Утверждены приоритет и provider-routing правила:
     - `DS_1214`: `provider: { order: ["anyscale", "modelrun/fp4"], allow_fallbacks: false }` (первая модель);
     - `DS_1017`: `provider: { order: ["sail-research", "cohere"], allow_fallbacks: false }`;
     - `GLM`: `provider: { order: ["wafer/us", "pareto-inference/nvfp4"], allow_fallbacks: false }`;
     - `MISTRAL_FLASH` (опциональный резерв): `provider: { order: ["mistral/contributor", "mistral/zdr"], allow_fallbacks: false }`;
     - `MISTRAL_NANO` в цепочку **не включать**.
   - **Что не определено в коде:** точные строковые идентификаторы моделей (`model.id` в API провайдера) для `DS_1214`, `DS_1017`, `GLM`, `MISTRAL_FLASH` и через какой провайдер из `MODEL_PROVIDERS` они вызываются (`openrouter`, `claudehub` или новый провайдер с отдельным `BASE_URL`/`API_KEY`). Сейчас в `registry.ts` есть только `deepseek-v4.1-flash-1017`, `Qwen-3.8-Max`, `kimi-k3.1-pro` на `claudehub`.
2. **Наличие 5 проектов с заполненным `profile` в живой БД:**
   - В `apps/api/src/shared/db/seed.ts` таблица `projects` сейчас не сидируется. Перед e2e-проверкой нужно подтвердить, заведены ли уже в БД 5 проектов из `ProjectsLittleData.md` с непустым полем `profile`, или нужно добавить их идемпотентный сид.
3. **Влияние отсутствующей даты (`dueDate: null`) на статус карточки в v1:**
   - Поскольку полный цикл уточнений в v1 не реализуется, а `tasks.due_date` в БД nullable (в отличие от `tasks.project_id NOT NULL`), нужно подтвердить правило для `validateTaskDraft()`:
     - Вариант A (рекомендуемый для v1): `NEEDS_CLARIFICATION` ставится при отсутствии `title` или `projectId`; если нет только `dueDate`, статус остаётся `PENDING`, а `"dueDate"` всё равно добавляется в `missingFields` как подсказка для карточки.
     - Вариант B: отсутствие `dueDate` также переводит карточку в `NEEDS_CLARIFICATION`.
4. **Чтение `pending_actions` на фронте:**
   - В `apps/api/src/app/routes/` сейчас нет роутов для `pending_actions`. По договорённости фронт забирает `pending_action` из БД после `DONE`. Уточнить, нужен ли в этом срезе минимальный read-only endpoint (например, `GET /api/pending-actions?runId=...`) или чтение делает отдельный слой/разработчик.
5. **Источник таймзоны для календаря:**
   - По умолчанию используется `Europe/Moscow`. Уточнить, достаточно ли константы `Europe/Moscow` в v1 или нужно читать `user_settings.timezone` из БД (с fallback на `Europe/Moscow`).

---

## 3. Сквозной поток данных (Data Flow)

Граница ответственности сохраняется строго как в `VoiceStepV2`:
- **`features/assistant/assistant-run`** — единственный оркестратор, который управляет жизненным циклом `assistant_runs`, вызывает `VoiceRun`, затем `CommandRun`, и пишет прогресс/итог в БД.
- **`features/assistant/command-run`** — чистый пайплайн оркестрации команды: читает нужные данные через переданные зависимости (`deps`), делает LLM-вызовы и детерминированные проверки, но **сам не пишет** в `assistant_runs`, `pending_actions` и `assistant_context`.
- **`entities/*`** — только SQL-операции и доменные типы.

### 3.1. Этап 1 — Вход и очистка текста (без изменений контракта)

1. `POST /api/voice/transcriptions` или `POST /api/assistant/text-inputs` запускают `runAssistantRun` / `enqueueAssistantRun` (HTTP-контракты не меняются).
2. `stt` → `validation` работают как сейчас (`runVoiceRun`).
3. После успешного `ValidationRun` вызывается `persistValidationResult`:
   - В отличие от текущей реализации, `assistantRunsRepository.updateAfterValidation` переводит `stage` не в `"saving"`, а в **`"routing"`** (т.к. сразу следом стартует `CommandRun`).
   - `textAfter`, `llmDiff`, `promptVersion`, `contentHash`, `pipelineStats` и накопленные `costs` (`speechToText`, `validationRun`) сохраняются до старта `CommandRun` — если `CommandRun` упадёт, очищенный текст и стоимость первых шагов в БД не потеряются.

### 3.2. Этап 2 — `CommandRun`: `routing` → `retrieval` → `proposing` → `validateTaskDraft`

`executeAssistantRun` запускает `runCommandRun`, передавая:
- `assistantId`, `contextTtlMinutes` (из загруженного `assistant`);
- `textAfter`;
- текущую дату/время (`now`, по умолчанию `new Date()`) и `timezone` (`Europe/Moscow`);
- опциональный observer `onStageChange(stage, partialCosts)` — чтобы при переходе из `routing` в `proposing` обновить `assistant_runs.stage = "proposing"` и промежуточные `costs`.

Внутри `CommandRun` выполняются 4 последовательных шага:

#### Шаг 2.1. Подготовка контекста и реестра проектов (код + БД read-only)
- Загружается список активных проектов из `projects` (`isActive = true` и `archivedAt IS NULL`): `{ id, name, description, profile }`.
- Если `contextTtlMinutes > 0`, загружается окно недавних реплик из `assistant_context` (`status = 'IN_CONTEXT'`, `createdAt >= now - contextTtlMinutes`, не более лимита окна, отсортированных хронологически — от старых к новым) с полями `role`, `text`, `pendingActionId`, `metadata`, `createdAt`. Если `contextTtlMinutes === 0`, передаётся пустой список.

#### Шаг 2.2. Классификатор #1 — Router (`stage: "routing"`, LLM-вызов #1)
- Загружается промпт `assistant_router` из таблицы `prompts` через `promptsRepository.getByName`. Если промпт не найден — ошибка `prompt_not_configured` (как в `ValidationRun`).
- **Вход в LLM:**
  - системный промпт `assistant_router` (узкий промпт классификатора v1: определяет намерение, проект и ключевые слова для поиска; доступные `intent` в v1 — только `"task.create"` и `"unknown"`);
  - пользовательский контекст: `textAfter`, недавний диалог из `assistant_context` (если есть), компактный список активных проектов (`id`, `name`, `profile` или fallback на `description`).
- **Вызов LLM:** через `chatCompletionWithFallback` с кейсом `commandRouter` (`temperature: 0`, `jsonMode: "json_object"`).
- **Валидация ответа (Zod, `routerOutputSchema`):**
  - `intent`: `"task.create" | "unknown"`;
  - `projectId`: `string | null` (UUID выбранного проекта, если модель уверена);
  - `projectCandidates`: массив до 2 объектов `{ projectId: string, confidence: "high" | "medium" | "low", reason: string }` (заполняется, если есть сомнение между проектами или для пояснения выбора);
  - `searchKeywords`: `string` (1–5 ключевых слов из запроса для FTS/trgm поиска похожих задач; пустая строка, если нечего искать).
- **Ветвление после Router:**
  - Сначала код очищает `projectId` и `projectCandidates`: все ID, которых нет в списке активных проектов, отбрасываются (если `projectId` невалиден — становится `null`).
  - Если `intent === "unknown"` — `CommandRun` сразу завершает работу с `outcome: "ignored"`, возвращает накопленные `costs` (`commandRouter`) и `proposal: null`. Запись в `pending_actions` **не создаётся**.
  - Если `intent === "task.create"` — пайплайн идёт к Retrieval и обработчику из реестра `ACTION_HANDLERS["task.create"]`.

#### Шаг 2.3. Внутренний Retrieval (код + PostgreSQL, без LLM)
- Выполняется через `tasksSearchRepository.findSimilarActiveTasks`:
  - Ищет только среди активных незавершённых задач (`status = 'IN_PROGRESS'` и `is_active = true`).
  - Если `projectId` определён — фильтрует по `project_id = projectId`; если `projectId === null`, ищет по всем активным проектам (или по `projectCandidates`, если они есть).
  - Поисковый запрос: комбинация PostgreSQL FTS (`to_tsvector('russian', coalesce(title, '') || ' ' || coalesce(description, '')) @@ plainto_tsquery('russian', query)`) и `pg_trgm` (`similarity(title, query) >= threshold` / `word_similarity`), используя уже созданные GIN-индексы `tasks_search_fts_idx`, `tasks_title_trgm_idx`, `tasks_description_trgm_idx`.
  - В качестве `query` используются `searchKeywords` от Router (при пустых ключевых словах — нормализованный `textAfter`).
  - Возвращает до **5** кандидатов с полями: `{ id, projectId, title, dueDate, dueTime, status, score }`, отсортированных по релевантности (`score desc`).
  - Ошибка или пустой результат поиска не блокируют создание черновика (при пустом результате возвращается `[]`).

#### Шаг 2.4. Доменный хэндлер `task.create` (`stage: "proposing"`, LLM-вызов #2) + `validateTaskDraft()`
- Перед вызовом LLM срабатывает `onStageChange("proposing", costs)` — в БД обновляется `assistant_runs.stage = "proposing"` и `costs` с уже потраченной стоимостью `commandRouter`.
- Загружается промпт `agent_task_create` из таблицы `prompts` через `promptsRepository.getByName` (если отсутствует — `prompt_not_configured`).
- Кодом генерируется **мини-календарь на 14 дней вперёд** от `now` в таймзоне `Europe/Moscow` (дата `YYYY-MM-DD`, день недели по-русски, пометки «сегодня» / «завтра» / «послезавтра») — передаётся в сообщение для точного разрешения фраз вроде *«во вторник»*, *«на следующей неделе»*.
- **Вход в LLM (`agent_task_create`):**
  - узкий системный промпт **только** под извлечение 1 задачи;
  - `textAfter` + недавний `assistant_context`;
  - выбранный проект (или список `projectCandidates`, если проект не определён однозначно);
  - мини-календарь на 14 дней;
  - найденные похожие активные задачи из Retrieval (чтобы при явном совпадении модель могла учесть формулировку, не выдумывая дубль).
- **Вызов LLM:** через `chatCompletionWithFallback` с кейсом `taskCreate` (`temperature: 0`, `jsonMode: "json_object"`).
- **Выход LLM (валидируется Zod-схемой `taskCreateLlmOutputSchema`):**
  - `title`: `string | null` (короткая формулировка задачи в инфинитиве/глагольной форме);
  - `description`: `string | null` (доп. детали из речи, если есть; не дублирует `title`);
  - `dueDate`: `string | null` (строго `YYYY-MM-DD` или `null`);
  - `dueTime`: `string | null` (строго `HH:mm` или `null` — **только** если пользователь явно назвал время);
  - `dateApproximate`: `boolean` (`true` для смазанных сроков вроде «на следующей неделе», «в конце месяца», «после праздников»);
  - `priority`: `"NORMAL" | "URGENT"` (по умолчанию `"NORMAL"`, `"URGENT"` только при явной срочности);
  - `clarificationQuestion`: `string | null` (короткий вопрос на случай нехватки данных — сохраняется в `pending_actions.clarification_question` как подсказка пользователю).
- **Детерминированный валидатор `validateTaskDraft()` (чистая TS-функция, без LLM):**
  - Проверяет валидность `dueDate` (существующая календарная дата формата `YYYY-MM-DD`; битую дату обнуляет в `null`).
  - Проверяет `dueTime` (формат `HH:mm`, `00:00–23:59`; если `dueDate === null`, `dueTime` обнуляется или не выставляется без даты; время никогда не подставляется по умолчанию).
  - Проверяет `projectId` по списку активных проектов (несуществующий → `null`).
  - Нормализует `title` (trim; пустая строка → `null`).
  - Формирует `missingFields`: список отсутствующих полей (минимум `"title"`, `"projectId"`, и при отсутствии даты — `"dueDate"`).
  - Вычисляет итоговый `status` черновика: `NEEDS_CLARIFICATION` или `PENDING` (см. раздел 2, п. 3 — по умолчанию `NEEDS_CLARIFICATION` при отсутствии `title` или `projectId`).
  - Сверяет найденные Retrieval-задачи с извлечённой `dueDate`:
    - оставляет топ-3 совпадения выше порога сходства (усиленный приоритет/пометка `sameOrNearDate: true`, если `dueDate` совпадает или находится в пределах `±2` дней);
    - формирует мягкие неблокирующие `warnings` (текст предупреждения + ссылки на похожие задачи).
  - Собирает готовый `CommandProposal` для сохранения: `actionType: "task.create"`, `status`, `payload`, `candidates`, `clarificationQuestion`, `expiresAt = now + 12h`.

### 3.3. Контракт `pending_actions.payload` и `candidates` для `task.create`

Чтобы контракт был единым для бэкенда и будущего UI:

- **`pending_actions.payload` (JSONB):**
  - `title`: `string | null`
  - `description`: `string | null`
  - `projectId`: `string | null`
  - `projectName`: `string | null` (денормализованное имя для удобного показа в карточке)
  - `dueDate`: `string | null` (`YYYY-MM-DD`)
  - `dueTime`: `string | null` (`HH:mm`)
  - `dateApproximate`: `boolean`
  - `priority`: `"NORMAL" | "URGENT"`
  - `missingFields`: массив из `"title" | "projectId" | "dueDate"`
  - `warnings`: массив объектов `{ code: "similar_task_found", message: string, taskId: string, taskTitle: string, taskDueDate: string | null, sameOrNearDate: boolean }`
- **`pending_actions.candidates` (JSONB-массив, не null, default `[]`):**
  - Дискриминированный массив вариантов выбора (`kind: "project" | "similar_task"`):
    - `{ kind: "project", projectId, name, confidence, reason }` — варианты проекта, если классификатор не уверен на 100%;
    - `{ kind: "similar_task", taskId, projectId, title, dueDate, score, sameOrNearDate }` — похожие активные задачи из Retrieval.
  - В будущих ручках (`task.update`, `task.complete`, `project.update_information`) этот же массив `candidates` будет использоваться для выбора конкретной целевой задачи/заметки, когда найдено несколько совпадений.

### 3.4. Этап 3 — Сохранение предложения (`saving → done`)

Перед транзакцией (опционально) или внутри финальной операции `finalizeAssistantRun` (в `persist-run.ts`, обёрнута в `withDbRetry`):
1. В одной PostgreSQL-транзакции:
   - Если `CommandRun` вернул `proposal` (для `intent = task.create`):
     - Вставляется запись в `pending_actions` (`assistantId`, `runId`, `actionType`, `status`, `payload`, `candidates`, `clarificationQuestion`, `expiresAt`).
     - Для идемпотентности повторного вызова транзакции при retry: проверять, не создана ли уже запись `pending_actions` для данного `runId`, либо не вставлять дубль при уже переведённом в `DONE` `assistant_runs`.
   - `assistant_runs` переводится в `status = "DONE"`, `stage = "done"`, `error = null`, с итоговым объектом `costs` (`speechToText` + `validationRun` + `commandRouter` + `taskCreate`) и объединёнными `pipelineStats`.
   - В `assistant_context` пишутся реплики (идемпотентно через `onConflictDoNothing` по уникальному индексу `(run_id, role)`):
     - реплика `role: "USER"`, `text: textAfter`, `pendingActionId: createdPendingActionId ?? null`, `metadata: { intent, projectId }`;
     - если создан `pending_action` — реплика `role: "ASSISTANT"`, `text`: краткое текстовое резюме подготовленной карточки (или `clarificationQuestion`), `pendingActionId: createdPendingActionId`, `metadata: { intent, actionType, status, projectId }`.
   - Выполняется существующая архивация окна `assistant_context` (`listWindowIds` + `archiveOutsideWindow` с лимитом `CONTEXT_WINDOW_LIMIT`).
2. Возвращается `AssistantRunResult` (сохраняя обратную совместимость существующих полей `id`, `status`, `createdAt`, `source`, `textBefore`, `text`, `voiceRun`, `pipelineStats` + опционально `pendingActionId` для внутреннего использования/тестов; публичный контракт `runs.routes.ts` не ломается — фронт забирает `pending_action` из БД).

### 3.5. Обработка ошибок и деградация в `CommandRun`

- `prompt_not_configured` (нет `assistant_router` или `agent_task_create` в таблице `prompts`) → `safeFailRun(runId, "prompt_not_configured")` + `AppError("prompt_not_configured", 500, ...)`.
- `ConfigError` (не настроены env провайдера LLM) → `safeFailRun(runId, "command_config_error")` + `500`.
- Отказ всей fallback-цепочки LLM или невалидный JSON после исчерпания попыток парсинга/ретрая → `safeFailRun(runId, "command_failed")` (при этом уже сохранённые `textAfter`, `stage` и накопленные `costs` остаются в строке `assistant_runs`).
- Сбой финальной транзакции `saving` → как сейчас `safeFailRun(runId, "save_failed")` с сохранением предыдущего прогресса.

---

## 4. Архитектурные изменения по модулям (FSD)

### 4.1. Новые и обновляемые сущности (`apps/api/src/entities/`)

- **`entities/project/` (новый модуль):**
  - `model/types.ts` — `ActiveProjectForRouting` (`id`, `name`, `description`, `profile`).
  - `api/projects.repository.ts` — `listActiveForRouting()`: `SELECT id, name, description, profile FROM projects WHERE is_active = true AND archived_at IS NULL ORDER BY name ASC`.
- **`entities/task/` (новый модуль):**
  - `model/types.ts` — `SimilarActiveTask`, `FindSimilarTasksInput`.
  - `api/tasks.repository.ts` — `findSimilarActiveTasks(input)`: параметризованный Drizzle SQL-запрос с `to_tsvector('russian', ...)` + `plainto_tsquery('russian', ...)` и `pg_trgm` (`similarity` / `word_similarity`) по `tasks` с фильтром `status = 'IN_PROGRESS' AND is_active = true` (и опциональным фильтром по `projectId` / `projectIds`).
- **`entities/pending-action/` (новый модуль):**
  - `model/types.ts` — `PendingActionStatus`, `PendingActionCandidate`, `TaskCreatePayload`, `TaskDuplicateWarning`, `CreatePendingActionInput`.
  - `api/pending-actions.repository.ts` — `create(executor, input)` и `findByRunId(executor, runId)` (принимает `DbExecutor`, чтобы работать внутри транзакции `finalizeAssistantRun`).
- **`entities/assistant-context/` (расширение существующего модуля):**
  - `api/assistant-context.repository.ts`:
    - расширить `insertInContext` опциональными полями `role` (default `"USER"`), `pendingActionId`, `metadata`;
    - добавить `listRecentInContext(assistantId, { ttlMinutes, limit })`: если `ttlMinutes === 0`, сразу возвращает `[]`; иначе выбирает `status = 'IN_CONTEXT'` с `createdAt >= now - ttlMinutes`, лимитирует и возвращает в хронологическом порядке (`asc`) для передачи в промпт.
- **`entities/assistant-run/` (расширение существующего модуля):**
  - `model/types.ts` — расширить `AssistantRunStage` до `"stt" | "validation" | "routing" | "proposing" | "saving" | "done"`.
  - `api/assistant-runs.repository.ts` — в `updateAfterValidation` перевести `stage` в `"routing"`; добавить `updateStageAndCosts(id, { stage, costs, pipelineStats? })` для переходов `routing → proposing → saving`.

### 4.2. Модели и LLM-адаптер (`features/assistant/models/` и `integrations/llm/`)

- **`features/assistant/models/types.ts`:**
  - Расширить `AssistantStageKey`: `"speechToText" | "validationRun" | "commandRouter" | "taskCreate"`.
  - Добавить тип `ProviderRoutingPreference`: `{ order: readonly string[]; allow_fallbacks: boolean }`.
- **`features/assistant/models/registry.ts`:**
  - Расширить `ModelDefinition` опциональным полем `providerRouting?: ProviderRoutingPreference`.
  - Добавить новые модели (`DS_1214`, `DS_1017`, `GLM`, при необходимости `MISTRAL_FLASH`; без `MISTRAL_NANO`) после уточнения их точных ID и `providerId` (раздел 2, п. 1).
  - Расширить `ModelCase`: `"transcriptStep" | "commandRouter" | "taskCreate"`.
  - В `BASE_CASES` оставить `transcriptStep` без регрессий и добавить цепочки `commandRouter` и `taskCreate` (с `DS_1214` первой, далее `DS_1017`, далее `GLM`, и при необходимости `MISTRAL_FLASH`).
  - Проверить `getPublicModelSettings()`: возвращаемый формат `{ providers, models, cases, transcriptionModel }` должен остаться обратно совместимым с `apps/web/src/features/assistant-models/lib/api.ts`.
- **`shared/lib/env.ts` и `integrations/llm/openai-compatible-llm.ts`:**
  - Добавить опциональное `providerRouting?: ProviderRoutingPreference` в `LlmConfig` и прокидывать его из `ModelDefinition` в `getLlmConfigForModel`.
  - Добавить опциональные overrides (`temperature`, `maxTokens`, `jsonMode`, `reasoningEffort`) при создании `LlmConfig` для кейсов оркестратора (чтобы `commandRouter` и `taskCreate` гарантированно шли с `temperature: 0` и `json_object` и адекватным `maxTokens`).
  - В `requestCompletion` (`openai-compatible-llm.ts`): если `config.providerRouting` задан, добавлять `provider: config.providerRouting` в JSON-тело запроса (по аналогии с `whisper-stt.ts`).
  - Сделать в `openai-compatible-llm.ts` фабрику/обёртку (например, `createLlmCallerForCase(modelCase)`), которая переиспользует `chatCompletionWithFallback` с нужной цепочкой из `BASE_CASES[modelCase].models` (не дублируя транспортный код).

### 4.3. Новый модуль `apps/api/src/features/assistant/command-run/`

Симметричная `validation-run` структура в рамках FSD:

- `index.ts` — точка входа `runCommandRun(input, deps)`: координирует чтение проектов/контекста → `runRouter` → ветвление по `intent` → `ACTION_HANDLERS[intent]` → сбор `costs` и `pipelineStats`.
- `model/config.ts` — константы:
  - имена промптов `COMMAND_PROMPT_NAMES` (`router: "assistant_router"`, `taskCreate: "agent_task_create"`);
  - `PENDING_ACTION_TTL_HOURS = 12`;
  - `CALENDAR_HORIZON_DAYS = 14`, `DEFAULT_TIMEZONE = "Europe/Moscow"`;
  - пороги и лимиты поиска дублей (`SIMILAR_TASKS_LIMIT = 5`, `DUPLICATE_WARNING_MAX = 3`, `SIMILAR_TASK_MIN_SCORE`, `NEAR_DATE_WINDOW_DAYS = 2`);
  - число попыток парсинга/валидации JSON ответа LLM (например, 1 повтор при невалидном JSON/Zod-ошибке, без раздувания латентности).
- `model/types.ts` — все типы `CommandRunInput`, `CommandRunDeps`, `CommandRunResult`, `CommandProposal`, `ActionHandler`, `RouterOutput`, `TaskCreateDraft`, `CalendarDay`.
- `model/schemas.ts` — Zod-схемы `routerOutputSchema` и `taskCreateLlmOutputSchema` (используют уже установленный `zod`).
- `lib/calendar.ts` — чистая функция построения мини-календаря на 14 дней в заданной таймзоне (`Intl.DateTimeFormat`, без лишних npm-зависимостей).
- `lib/json-extract.ts` — безопасный парсинг JSON из `rawContent` (поддержка обёртки ```` ```json ```` если модель вернёт fenced block).
- `router/index.ts` — сбор сообщений для `assistant_router`, вызов LLM, валидация через `routerOutputSchema`, фильтрация `projectId`/`projectCandidates` по активным проектам.
- `handlers/registry.ts` — реестр `ACTION_HANDLERS`: интерфейс `ActionHandler` (`retrieve()`, `propose()`, `validateDraft()`) + регистрация `"task.create"`. Именно эта точка обеспечивает добавление остальных 18 инструментов без изменения `command-run/index.ts`.
- `handlers/task-create/index.ts` — реализация хэндлера `task.create`: вызов `tasksRepository.findSimilarActiveTasks`, сбор сообщений с календарём и похожими задачами, вызов LLM `agent_task_create`, вызов `validateTaskDraft()`.
- `handlers/task-create/validate-draft.ts` — чистая детерминированная функция `validateTaskDraft()`: проверка дат/времени, `projectId`, расчёт `missingFields`, `status`, `warnings`, `candidates`, `expiresAt`.

### 4.4. Промпты и сидирование (`apps/api/src/shared/db/seed.ts`)

- Подготовить два минимальных промпта:
  - `assistant_router` — короткий системный промпт классификатора (`task.create | unknown`, выбор проекта по `profile` с учётом правил из `ProjectsLittleData.md`, выделение `searchKeywords`, строгий JSON).
  - `agent_task_create` — короткий системный промпт экстрактора 1 задачи (правила для `title`, `description`, точных и смазанных дат по календарю, запрет на выдумывание `dueTime`, `priority`, строгий JSON).
- Добавить их авто-версионируемую загрузку в `seedDatabase()` через существующий `upsertPromptWithAutoVersion` (по аналогии с `voice_validation`).

### 4.5. Синхронизация стадий на фронте (`apps/web`)

- Обновить `AssistantRunStage` и словари подписей (`routing`: «Определение проекта и действия…», `proposing`: «Подготовка задачи…») в трёх файлах:
  - `apps/web/src/entities/assistant-run/model/types.ts` (`RUN_STAGE_LABELS`);
  - `apps/web/src/entities/audit/model/types.ts`;
  - `apps/web/src/entities/audit/lib/assistant-runs-api.ts` (`STAGE_LABELS`).
- Добавить при необходимости человекочитаемые подписи новых кодов ошибок (`command_failed`, `command_config_error`) в `RUN_ERROR_LABELS` / `ERROR_LABELS`.

---

## 5. Правила организации кода и комментариев

### 5.1. Организация кода
- **Типы и интерфейсы** — строго в выделенных файлах (`model/types.ts`, `types.ts`), не смешивать объявления общих типов с реализацией бизнес-логики и SQL-запросов.
- **Конфигурация и константы** — отдельно от логики: цепочки моделей и provider routing в `features/assistant/models/registry.ts`, стадии run в `features/assistant/assistant-run/model/config.ts`, параметры `CommandRun` (имена промптов, TTL 12ч, горизонт календаря, пороги дублей) в `features/assistant/command-run/model/config.ts`.
- **Zod-схемы** — отдельно в `features/assistant/command-run/model/schemas.ts`, а не встроенными в код LLM-вызова.
- **Границы FSD:** `entities/` не импортируют `features/`; `command-run` не обращается напрямую к `getDb()` и `assistantRunsRepository` — все внешние зависимости приходят через `deps` с дефолтными реализациями (как `defaultValidationRunDeps()` в `validation-run/index.ts`).

### 5.2. Требования к комментариям
- Комментировать **только важные и неочевидные решения или инварианты**, например:
  - почему `dueTime` сбрасывается при отсутствии `dueDate` и никогда не синтезируется;
  - почему `allow_fallbacks: false` задаётся в `providerRouting` при явной fallback-цепочке на уровне приложения;
  - почему `pending_actions` и реплики `assistant_context` создаются атомарно в финальной транзакции вместе с переводом `assistant_runs` в `DONE`, и как обеспечивается идемпотентность при `withDbRetry`;
  - почему при `contextTtlMinutes === 0` чтение контекста пропускается.
- **Не комментировать** очевидные шаги кода и не дублировать комментариями имена функций, типов или полей.

---

## 6. Как система будет расширяться дальше (контекст для закладки точек роста)

Исполнителю v1 не нужно реализовывать перечисленное ниже, но важно сохранить заложенные точки расширения:

1. **Подтверждение и отмена:** отдельные HTTP-ручки `POST /api/pending-actions/:id/confirm` (атомарный `UPDATE pending_actions SET status = 'APPLIED', resolved_at = now() WHERE id = $1 AND status = 'PENDING'` + `INSERT INTO tasks` в одной транзакции) и `/cancel`.
2. **Голосовое дозаполнение (`clarification`):** добавляется `intent: "clarification"` в `assistant_router` и хэндлер обновления существующего `pending_action` по `pending_action_id` из `assistant_context`.
3. **Остальные 18 инструментов:** добавляются новые значения `intent` в `assistant_router` и новые модули в `ACTION_HANDLERS` (`task.update`, `task.complete`, `project.add_information`, `project.search`, `marketing.*`) — у каждого свой короткий промпт в `prompts`, своя Zod-схема, свой Retrieval и свой `validateDraft()`. Позже `task.create` расширяется с 1 задачи на массив `tasks[]`.
4. **Векторный гибрид (`search_embeddings`):** на второй волне в Retrieval подключается гибрид FTS + `pgvector` (RRF) по `project_notes` и документам, а при росте числа проектов >30 — векторный pre-filter топ-5 проектов перед Router.

---

## 7. Минимальное тестирование (выполняется в конце)

Ограничиться минимальным набором unit-тестов (Vitest, без поднятия внешней БД и лишней тестовой инфраструктуры) + `typecheck`:

1. **Валидатор черновика и календарь (`validateTaskDraft` + `buildCalendar`):**
   - точная дата и время, смазанная дата (`dateApproximate: true`, `dueTime: null`), некорректная дата/время (не выдумываются, сбрасываются);
   - невалидный `projectId` → `null`, формирование `missingFields` и статуса (`PENDING` vs `NEEDS_CLARIFICATION`);
   - мягкое предупреждение о дубле (`warnings` и `candidates`) с приоритетом `sameOrNearDate: true`;
   - расчёт `expiresAt` ровно `+12 часов`.
2. **`runCommandRun` (с моками `deps`):**
   - основной happy path (`task.create` → router → retrieval → taskCreate → готовый `CommandProposal` + суммарные `costs`);
   - `intent: "unknown"` → `outcome: "ignored"`, `proposal: null`, LLM #2 (`agent_task_create`) и Retrieval не вызываются;
   - отсутствие промпта → `prompt_not_configured`;
   - `contextTtlMinutes = 0` → история контекста не запрашивается/пустая.
3. **LLM-адаптер (`claudehub-llm.test.ts`):**
   - передача `provider: { order, allow_fallbacks: false }` в body запроса, когда у модели задан `providerRouting`;
   - fallback по новой цепочке моделей при ошибке первой модели.
4. **Жизненный цикл `AssistantRun` (`assistant-run-persistence.test.ts`):**
   - обновить под новые стадии `stt → validation → routing → proposing → saving → done`;
   - проверка создания `pending_action` + двух записей `assistant_context` (`USER` и `ASSISTANT` с `pendingActionId`) в финальной транзакции при `task.create`;
   - проверка, что при `intent = unknown` `pending_action` не создаётся, но `USER`-контекст и `DONE` сохраняются;
   - проверка, что при сбое в `CommandRun` вызывается `safeFailRun`, а `textAfter` и `costs` предыдущих стадий остаются сохранёнными.
5. **Финальная проверка сборки:** `pnpm --filter @ai-assistant/api typecheck`, `pnpm --filter @ai-assistant/api test` и `pnpm --filter @ai-assistant/web typecheck` (из-за обновления `AssistantRunStage`).
