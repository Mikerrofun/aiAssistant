---

**Дата:** 30.12.2026
**Теги:** #features #assistant #command-run #task-create

---

# First Agent Hand — оркестрация команд (`CommandRun`) и создание черновика задачи (`task.create`)

## 1. Зачем

До этой реализации пайплайн `AssistantRun` завершался на этапе очистки транскрипта: голосовые и текстовые запросы проходили `stt → validation → saving → done`, после чего очищенный текст записывался в `assistant_runs` и `assistant_context`, но никаких действий с доменными сущностями не выполнялось.

Фича встраивает в `AssistantRun` этап оркестрации команд **`CommandRun`** (`routing → proposing`) и переводит финальное сохранение (`saving → done`) на атомарное создание черновика действия в `pending_actions` вместе с парой реплик диалогового контекста (`USER` и `ASSISTANT`). В первом вертикальном срезе поддерживается намерение `task.create` (подготовка черновика одной задачи с маршрутизацией по активным проектам, поиском похожих активных задач и детерминированной валидацией полей) и ветка `unknown` (завершение прогона без создания `pending_action`).

Прямая запись в таблицу `tasks` и HTTP-ручки подтверждения/отмены (`confirm` / `cancel`) в этот срез не входят — задача подготавливается как `pending_action` со сроком жизни 12 часов.

---

## 2. Где/что уже было

Новая функциональность интегрирована в существующий контур `apps/api` и `apps/web` без изменения HTTP-контрактов приёма запросов (`POST /api/voice/transcriptions`, `POST /api/assistant/text-inputs`) и без дополнительных SQL-миграций:

- **Схема БД (`apps/api/src/shared/db/schema/`):** таблицы `projects` (с полем `profile`), `tasks` (с `project_id NOT NULL`, `date_approximate`, GIN-индексами `tasks_search_fts_idx`, `tasks_title_trgm_idx`, `tasks_description_trgm_idx`), `pending_actions` (с `candidates` и enum `pending_action_status`), `assistant_context` (с `role`, `pending_action_id`, `metadata` и уникальным частичным индексом `assistant_context_run_unique_idx` по `(run_id, role) WHERE run_id IS NOT NULL`) и `user_settings` (`timezone`) уже существовали в БД и Drizzle-схеме.
- **Оркестратор `AssistantRun` (`apps/api/src/features/assistant/assistant-run/`):** использованы существующие точки входа `runAssistantRun` / `enqueueAssistantRun`, создание записи `PROCESSING`, `safeFailRun` (переводит `status` в `FAILED` без затирания накопленных `stage`, `textAfter` и `costs`), а также паттерн инкрементальной записи прогресса через `withDbRetry`.
- **Модели и LLM-транспорт (`apps/api/src/features/assistant/models/registry.ts`, `openai-compatible-llm.ts`, `env.ts`):**
  - `transcriptStep` переведён на OpenRouter: `deepseek/deepseek-v4.1-flash-1017` (`sail-research → cohere`) → `deepseek/deepseek-v4.1-flash-1214` (`anyscale → modelrun/fp4`) → `z-ai/glm-5.3-flash` (`wafer/us → pareto-inference/nvfp4`), с `ttftTimeoutMs = 15_000`, `idleTimeoutMs = 15_000`, `retryAttempts = 2`, `reasoningEffort = "none"` (`reasoning: { enabled: false }`).
  - В `ValidationRun` добавлен порог `SKIP_LLM_VALIDATION_MAX_CHARS = 100`: если после `Cleaner + Autofix` нет ошибок (`autofix.validation.ok === true`) и длина текста `≤ 100` символов, LLM-шаг валидации пропускается.
  - Для `commandRouter` и `taskCreate` используется цепочка OpenRouter `DS_1214 → DS_1017 → GLM` с теми же таймаутами `15_000` мс и `retryAttempts = 2`.
- **Промпты и сидирование:** загрузка промптов через `promptsRepository.getByName` и авто-версионируемый сид `upsertPromptWithAutoVersion` в `apps/api/src/shared/db/seed.ts` переиспользованы для `assistant_router` и `agent_task_create`.
- **Фронтенд (`apps/web`):** отображение стадий и ошибок прогона на `/agent` и `/settings/audit` уже работало через `AssistantRunStage` и словари подписей — добавлены новые стадии `routing`, `proposing` и коды ошибок `CommandRun`.

---

## 3. Архитектура

### Структура модулей

```
AssistantRun (features/assistant/assistant-run)
├── VoiceRun → ValidationRun   — STT и очистка текста (без изменений контракта)
├── CommandRun (features/assistant/command-run)
│   ├── Context & Projects     — read-only загрузка активных проектов и окна диалога
│   ├── Router                 — LLM #1 (assistant_router): intent, projectId, candidates, searchKeywords
│   └── ACTION_HANDLERS        — реестр доменных обработчиков по SupportedActionIntent
│       └── task.create
│           ├── Retrieval      — FTS (russian) + pg_trgm поиск похожих активных задач
│           ├── Propose        — мини-календарь (14 дней) + LLM #2 (agent_task_create)
│           └── validateDraft  — детерминированная проверка дат/времени, missingFields, дублей, TTL 12ч
├── Persistence (persist-run)  — инкрементальный прогресс стадий + атомарная транзакция saving → done
└── Web stage/error labels     — синхронизация AssistantRunStage и кодов ошибок в apps/web
```

### Границы ответственности и контракты

| Модуль / функция | Ответственность | Принимает → возвращает | Взаимодействия |
|---|---|---|---|
| `executeAssistantRun` | Координация жизненного цикла `assistant_runs`, запись прогресса и обработка ошибок | `Assistant`, `runId`, `AssistantRunInput` → `AssistantRunResult` | Вызывает `runVoiceRun`, `userSettingsRepository.getTimezone`, `runCommandRun`, `persistStageProgress`, `finalizeAssistantRun`, `safeFailRun` |
| `runCommandRun` | Чистый пайплайн оркестрации команды без прямых записей в БД | `CommandRunInput`, `CommandRunDeps` → `CommandRunResult` | Читает проекты и контекст через `deps`, вызывает `runRouter`, `ACTION_HANDLERS[intent]` и `onStageChange` |
| `runRouter` | Классификация намерения, выбор проекта и ключевых слов | `RunRouterInput` → `RunRouterResult` | Загружает `assistant_router`, вызывает `callStructuredLlm` (`routerOutputSchema`), отфильтровывает невалидные `projectId` |
| `taskCreateHandler` | Доменный обработчик `task.create` (`retrieve`, `propose`, `validateDraft`) | `ActionHandlerContext` → `CommandProposal` | Вызывает `tasks.findSimilarActiveTasks`, `buildCalendar`, `callStructuredLlm` (`taskCreateLlmOutputSchema`), `validateTaskDraft` |
| `validateTaskDraft` | Детерминированная валидация черновика задачи | `ValidateTaskDraftInput` → `CommandProposal` | Без внешних вызовов; проверяет даты/время, проект, статус, дубли, `expiresAt` |
| `createLlmCallerForCase` | Фабрика LLM-вызова по кейсу с fallback и routing провайдеров | `ModelCase`, `LlmConfigOverrides?` → `LlmCallModel` | Вызывает `chatCompletionWithFallback` → `chatCompletion` (SSE + TTFT/idle/loop guard) |
| `finalizeAssistantRun` | Атомарная фиксация `DONE`, `pending_actions` и реплик `assistant_context` | `FinalizeAssistantRunInput` → `{ createdAt, pendingActionId }` | Работает в `withDbRetry` + транзакции Drizzle; вызывает `pendingActionsRepository`, `assistantContextRepository` |

### Жизненный цикл стадий `AssistantRunStage`

```
voice: stt ──→ validation ──→ routing ──→ proposing ──→ saving ──→ done
text:          validation ──→ routing ──→ proposing ──→ saving ──→ done
                                 │
                   intent=unknown└────────────────────→ saving ──→ done (без pending_action)
```

При ошибке на любом этапе `safeFailRun` переводит `assistant_runs.status` в `FAILED` с кодом ошибки, не перезаписывая текущий `stage`, `textAfter` и ранее сохранённые `costs`.

---

## 4. Реализация

### 4.1. Модели, provider routing и защита стрима

В `apps/api/src/features/assistant/models/types.ts` расширены ключи стадий стоимости и добавлен тип маршрутизации провайдеров:

```ts
// apps/api/src/features/assistant/models/types.ts
export type ProviderRoutingPreference = {
  order: readonly string[];
  allow_fallbacks: boolean;
};

export type AssistantStageKey =
  | "speechToText"
  | "validationRun"
  | "commandRouter"
  | "taskCreate";
```

В `apps/api/src/features/assistant/models/registry.ts` в `MODEL_CATALOG` добавлены три OpenRouter-модели, используемые в `commandRouter`, `taskCreate` (`DS_1214 → DS_1017 → GLM`) и `transcriptStep` (`DS_1017 → DS_1214 → GLM`):

1. `deepseek/deepseek-v4.1-flash-1214` — `providerRouting: { order: ["anyscale", "modelrun/fp4"], allow_fallbacks: false }`
2. `deepseek/deepseek-v4.1-flash-1017` — `providerRouting: { order: ["sail-research", "cohere"], allow_fallbacks: false }`
3. `z-ai/glm-5.3-flash` — `providerRouting: { order: ["wafer/us", "pareto-inference/nvfp4"], allow_fallbacks: false }`

Флаг `allow_fallbacks: false` фиксирует детерминированный выбор апстрим-провайдеров внутри одной модели, а переключение между моделями контролируется приложением в `chatCompletionWithFallback`. В `getPublicModelSettings()` модели отдаются в прежнем формате (`id`, `name`, `providerId`, `kind`, `purpose`) без изменения контракта фронтенда.

В `apps/api/src/shared/lib/env.ts` тип `LlmConfig` дополнен полями `providerRouting?: ProviderRoutingPreference` и `reasoningEffort: ... | null`, а `getLlmConfigForModel(model, overrides?)` поддерживает per-case переопределения (`temperature`, `maxTokens`, `ttftTimeoutMs`, `idleTimeoutMs`, `reasoningEffort`, `jsonMode`).

В `apps/api/src/integrations/llm/openai-compatible-llm.ts`:

- `requestCompletion` добавляет в JSON-тело `provider: config.providerRouting` (если задан), при `reasoningEffort === "none"` передаёт `reasoning: { enabled: false }` (отключение рассуждений на OpenRouter), а при `null` опускает оба поля.
- Поверх существующих таймеров `ttftTimeoutMs` и `idleTimeoutMs` на каждом SSE-чанке (`rawContent` и `reasoning`) запускается `hasStreamRepetitionLoop(text)`: функция проверяет хвост длиной до 1600 символов на 6+ подряд идущих повторов фрагмента длиной 20–200 символов. При срабатывании поток немедленно прерывается через `controller.abort()` и выбрасывается `AdapterError("llm_stream_loop", ..., { retryable: false })`.
- `retryable: false` не тратит 3 повтора `withRetry` на тот же детерминированный запрос при `temperature: 0`, а сразу передаёт управление следующей модели в `chatCompletionWithFallback`.
- `createLlmCallerForCase(modelCase, overrides)` собирает `LlmCallModel` поверх `BASE_CASES[modelCase].models`.

### 4.2. Read-only репозитории и сущности БД

- **`projectsRepository.listActiveForRouting()`** (`apps/api/src/entities/project/api/projects.repository.ts`): выбирает `id`, `name`, `description`, `profile` для проектов с `is_active = true AND archived_at IS NULL`, отсортированных по `name ASC`.
- **`tasksRepository.findSimilarActiveTasks(input)`** (`apps/api/src/entities/task/api/tasks.repository.ts`): ищет до `limit` (по умолчанию 5, максимум 20) активных незавершённых задач (`status = 'IN_PROGRESS' AND is_active = true`), ограничивая область по `projectId` или `projectIds` (если переданы). Комбинирует PostgreSQL FTS (`to_tsvector('russian', ...) @@ plainto_tsquery('russian', query)`) с обязательным минимальным триграммным пересечением (`trgmScore >= 0.3`) и `pg_trgm` (`>= 0.45`), чтобы отсекать ложные совпадения по одному слову. Итоговый `score` приводится к `[0, 1]`, выдача сортируется по `score DESC, updated_at DESC`.
- **`userSettingsRepository.getTimezone(fallback)`** (`apps/api/src/entities/user-settings/api/user-settings.repository.ts`): читает последнюю запись `user_settings.timezone`, валидирует IANA-идентификатор через `Intl.DateTimeFormat`, при отсутствии записи или ошибке возвращает `Europe/Moscow`.
- **`assistantContextRepository`** (`apps/api/src/entities/assistant-context/api/assistant-context.repository.ts`):
  - `insertInContext(executor, input)` принимает `role` (по умолчанию `"USER"`), `pendingActionId` и `metadata` и использует `.onConflictDoNothing()`.
  - `listRecentInContext(assistantId, { ttlMinutes, limit, now })` при `ttlMinutes <= 0` сразу возвращает `[]` без запроса к БД; иначе выбирает `IN_CONTEXT` записи не старше `now - ttlMinutes`, ограничивает окном и разворачивает в хронологический порядок.
- **`pendingActionsRepository`** (`apps/api/src/entities/pending-action/api/pending-actions.repository.ts`): предоставляет `findByRunId(executor, runId)` и `create(executor, input)`, принимающие транзакционный `DbExecutor`.
- **`assistantRunsRepository`** (`apps/api/src/entities/assistant-run/api/assistant-runs.repository.ts`): `updateAfterValidation` теперь ставит `stage: "routing"`, а новый метод `updateStageAndCosts(id, { stage, costs, pipelineStats? })` обновляет промежуточную стадию и стоимости для `PROCESSING`-запуска.

### 4.3. Пайплайн `CommandRun`

Центральная точка входа — `runCommandRun` в `apps/api/src/features/assistant/command-run/index.ts`. Зависимости передаются через `CommandRunDeps` (по умолчанию `defaultCommandRunDeps()`), поэтому пайплайн изолирован от `getDb()` и `assistantRunsRepository`:

```ts
// apps/api/src/features/assistant/command-run/index.ts
export async function runCommandRun(
  input: CommandRunInput,
  deps: CommandRunDeps = defaultCommandRunDeps(),
): Promise<CommandRunResult> {
  const now = input.now ?? new Date();
  const timezone = input.timezone ?? DEFAULT_TIMEZONE;

  const [projects, recentContext] = await Promise.all([
    deps.projects.listActiveForRouting(),
    input.contextTtlMinutes > 0
      ? deps.context.listRecentInContext(input.assistantId, {
          ttlMinutes: input.contextTtlMinutes,
          limit: CONTEXT_WINDOW_LIMIT,
          now,
        })
      : Promise.resolve([]),
  ]);

  const routerStep = await runRouter({ /* ... */ });
  const costs: AssistantCostBreakdown = { commandRouter: routerStep.costUsd };
  /* ... */
  if (routerStep.router.intent === "unknown") {
    return { outcome: "ignored", intent: "unknown", router: routerStep.router, proposal: null, costs, pipelineStats };
  }

  const handler = ACTION_HANDLERS[routerStep.router.intent];
  const [retrieved, proposed] = await Promise.all([
    handler.retrieve(handlerContext),
    handler.propose(handlerContext, []),
    input.onStageChange
      ? Promise.resolve(input.onStageChange("proposing", { ...costs })).catch(() => {})
      : Promise.resolve(),
  ]);
  costs[handler.stageKey] = proposed.costUsd;
  /* ... */
  const proposal = handler.validateDraft(handlerContext, retrieved, proposed.draft);

  return { outcome: "proposed", intent: routerStep.router.intent, router: routerStep.router, proposal, costs, pipelineStats };
}
```

#### Вызов структурированного JSON (`callStructuredLlm`)

`apps/api/src/features/assistant/command-run/lib/structured-llm.ts` и `lib/json-extract.ts` обслуживают оба LLM-шага (`commandRouter` и `taskCreate`):

- Конфигурации LLM заданы в `model/config.ts`: `temperature: 0`, `jsonMode: "json_object"`, `reasoningEffort: null`, `maxTokens: 1024` (router) / `1536` (taskCreate).
- `extractJsonObject` парсит сырой JSON, а при наличии markdown-ограждений ```` ```json ```` или лишнего текста вокруг извлекает внешний `{ ... }`.
- При ошибке парсинга JSON или валидации Zod-схемой выполняется до 1 повторного запроса (`COMMAND_JSON_MAX_ATTEMPTS = 2`) с коротким repair-сообщением, ошибки фиксируются в `pipelineStats` (`invalid_json` / `invalid_schema`), стоимость попыток суммируется. При исчерпании попыток выбрасывается `CommandPipelineError("command_failed")`.

#### Шаг 1 — Router (`router/index.ts`)

**`runRouter(input)`**

- Загружает промпт `assistant_router` из `prompts` (при отсутствии — `CommandPipelineError("prompt_not_configured")`).
- Формирует user-сообщение из недавнего диалогового контекста (если есть), списка активных проектов (`id`, `name`, `profile` с fallback на `description`) и `textAfter`.
- Валидирует ответ через `routerOutputSchema` (`intent: "task.create" | "unknown"`, `projectId`, `projectCandidates` до 2 элементов, `searchKeywords`).
- `sanitizeRouterProjects` очищает ответ: любой `projectId`, отсутствующий в списке активных проектов, сбрасывается в `null`; кандидаты фильтруются по активным проектам и дедуплицируются (максимум 2).

#### Реестр обработчиков (`handlers/registry.ts`) и `taskCreateHandler` (`handlers/task-create/index.ts`)

Обработчики регистрируются в `ACTION_HANDLERS: Record<SupportedActionIntent, ActionHandler<any, any>>` с тремя методами (`retrieve`, `propose`, `validateDraft`), что изолирует расширение на новые инструменты от ядра `runCommandRun`.

Для `"task.create"`:

1. **`retrieve(context)`:** использует `router.searchKeywords` (fallback на `textAfter`), вызывает `deps.tasks.findSimilarActiveTasks` с фильтром по `router.projectId` либо по `projectCandidates` (если проект не выбран однозначно), `limit = 5`. Любая ошибка БД при поиске перехватывается с предупреждением в лог и возвращает `[]`, не блокируя создание черновика.
2. **`propose(context, similarTasks)`:**
   - загружает промпт `agent_task_create` (при отсутствии — `prompt_not_configured`);
   - строит 14-дневный мини-календарь функцией `buildCalendar(now, timezone, 14)` (`lib/calendar.ts`) через `Intl.DateTimeFormat` с привязкой шагов к UTC-полдню (защита от сдвигов на границах DST), русскими днями недели и метками `сегодня` / `завтра` / `послезавтра`;
   - передаёт в LLM контекст диалога, календарь, выбранный проект (или кандидатов), найденные похожие задачи и `textAfter`;
   - валидирует ответ через `taskCreateLlmOutputSchema` (`title`, `description`, `dueDate`, `dueTime`, `dateApproximate`, `priority`, `clarificationQuestion`).
3. **`validateDraft(context, similarTasks, draft)`** — вызывает чистую функцию `validateTaskDraft` (`handlers/task-create/validate-draft.ts`):
   - `parseValidIsoDate`: проверяет формат `YYYY-MM-DD` и существование календарной даты (например, `2026-02-30` → `null`).
   - `parseValidTime`: проверяет формат `HH:mm` (`00:00–23:59`). При отсутствии валидной `dueDate` значения `dueTime` и `dateApproximate` принудительно сбрасываются (`null` и `false`); время никогда не синтезируется.
   - `title` и `description` нормализуются (`trim`; пустая строка или дубль `title` в `description` → `null`); `projectId` повторно сверяется со списком активных проектов и дополняется денормализованным `projectName`.
   - `missingFields` собирает отсутствующие `"title"`, `"projectId"`, `"dueDate"`.
   - Статус черновика: при наличии **любого** элемента в `missingFields` (включая отсутствие `dueDate`) ставится `"NEEDS_CLARIFICATION"`, иначе `"PENDING"`.
   - При `"NEEDS_CLARIFICATION"` сохраняется `draft.clarificationQuestion` или генерируется детерминированный вопрос по `missingFields`; при `"PENDING"` поле равно `null`.
   - Похожие задачи с `score >= 0.55` (только близкие/точные пересечения) проверяются на близость даты (`sameOrNearDate: true` при разнице `≤ 2` дней), сортируются по приоритету `sameOrNearDate DESC, score DESC`, обрезаются до 3 записей и попадают в неблокирующие `payload.warnings` (`code: "similar_task_found"`) и `candidates` (`kind: "similar_task"`).
   - Если `!projectId` или `router.projectCandidates.length > 1`, в `candidates` добавляются элементы `{ kind: "project", projectId, name, confidence, reason }`.
   - `expiresAt` вычисляется строго как `now + 12 часов` (`PENDING_ACTION_TTL_MS`), формируется краткое `assistantSummary` для диалогового контекста.

### 4.4. Интеграция в `AssistantRun`, финальная транзакция и контракты данных

В `apps/api/src/features/assistant/assistant-run/index.ts` после `persistValidationResult` (который переводит `stage` в `"routing"` и фиксирует `textAfter` с накопленными `costs`):

1. Параллельно с запуском `VoiceRun` (`executeAssistantRun`) запускается префетч read-only данных для `CommandRun` (`userSettingsRepository.getTimezone()`, `projects`, `recentContext`, промпты `assistant_router` и `agent_task_create`).
2. После `persistValidationResult` (который переводит `stage` в `"routing"`) запускается `runCommandRun` с уже загруженными `prefetched`-данными и неблокирующим observer `onStageChange("proposing", partialCosts)` → `persistStageProgress`.
3. Объединяются `finalCosts` (`speechToText`, `validationRun`, `commandRouter`, `taskCreate`) и `finalPipelineStats`.
4. Напрямую вызывается `finalizeAssistantRun` (`apps/api/src/features/assistant/assistant-run/model/persist-run.ts`) без лишнего промежуточного `UPDATE stage = 'saving'`:

```ts
// apps/api/src/features/assistant/assistant-run/model/persist-run.ts
export async function finalizeAssistantRun(
  input: FinalizeAssistantRunInput,
): Promise<PersistAssistantRunResult> {
  return withDbRetry(() =>
    getDb().transaction(async (tx) => {
      const [updated] = await tx
        .update(assistantRuns)
        .set({
          status: "DONE",
          stage: ASSISTANT_RUN_STAGE.done,
          error: null,
          costs: input.costs,
          pipelineStats: input.pipelineStats,
        })
        .where(and(eq(assistantRuns.id, input.runId), eq(assistantRuns.status, "PROCESSING")))
        .returning({ createdAt: assistantRuns.createdAt });
      /* ... проверка идемпотентности уже DONE запуска ... */

      let pendingActionId: string | null = null;
      if (input.proposal) {
        const existingPending = await pendingActionsRepository.findByRunId(tx, input.runId);
        pendingActionId = existingPending
          ? existingPending.id
          : (await pendingActionsRepository.create(tx, { /* ... */ })).id;
      }

      await assistantContextRepository.insertInContext(tx, {
        assistantId: input.assistantId,
        runId: input.runId,
        role: "USER",
        text: input.textAfter,
        pendingActionId,
        metadata: { intent: input.intent, projectId: input.projectId },
      });

      if (input.proposal && pendingActionId) {
        await assistantContextRepository.insertInContext(tx, {
          assistantId: input.assistantId,
          runId: input.runId,
          role: "ASSISTANT",
          text: input.proposal.assistantSummary,
          pendingActionId,
          metadata: {
            intent: input.intent,
            actionType: input.proposal.actionType,
            status: input.proposal.status,
            projectId: input.projectId,
          },
        });
      }

      const keepIds = await assistantContextRepository.listWindowIds(tx, input.assistantId, CONTEXT_WINDOW_LIMIT);
      await assistantContextRepository.archiveOutsideWindow(tx, input.assistantId, keepIds);

      return { createdAt, pendingActionId };
    }),
  );
}
```

#### Контракт JSONB-полей `pending_actions` (`task.create`)

- **`payload` (`TaskCreatePayload`):** `title`, `description`, `projectId`, `projectName`, `dueDate` (`YYYY-MM-DD | null`), `dueTime` (`HH:mm | null`), `dateApproximate`, `priority` (`"NORMAL" | "URGENT"`), `missingFields` (`("title" | "projectId" | "dueDate")[]`), `warnings` (`{ code: "similar_task_found", message, taskId, taskTitle, taskDueDate, sameOrNearDate }[]`).
- **`candidates` (`PendingActionCandidate[]`):** дискриминированный массив объектов `kind: "project"` (`projectId`, `name`, `confidence`, `reason`) и `kind: "similar_task"` (`taskId`, `projectId`, `title`, `dueDate`, `score`, `sameOrNearDate`).

#### Промпты и синхронизация фронтенда

- Тексты промптов хранятся в `docs/Prompt/AssistantRouter.md` и `docs/Prompt/AgentTaskCreate.md` (блок ```` ```text ````) и загружаются в таблицу `prompts` через `seedDatabase()` в `apps/api/src/shared/db/seed.ts` с авто-инкрементом `file_version`.
- В `apps/web/src/entities/assistant-run/model/types.ts`, `apps/web/src/entities/audit/model/types.ts` и `apps/web/src/entities/audit/lib/assistant-runs-api.ts` тип `AssistantRunStage` дополнен значениями `"routing"` и `"proposing"`, добавлены подписи стадий и тексты ошибок `command_failed` и `command_config_error`; интервал поллинга `POLL_INTERVAL_MS` в `apps/web/src/widgets/app-shell/ui/app-shell.tsx` снижен с 2000 мс до 900 мс.

---

## 5. Потоки данных

### Основной поток (`voice` / `text` → `task.create`)

```
POST /api/voice/transcriptions | POST /api/assistant/text-inputs
    ↓
enqueueAssistantRun(input) → createProcessing (stage: stt | validation) → 202 Accepted
    ↓ (фон)
executeAssistantRun(assistant, runId, input)
    ├── runVoiceRun(...)
    │     ├── [voice] STT → onTranscript → persistSpeechToTextResult (stage → validation, textBefore, costs.speechToText)
    │     └── ValidationRun (ClaudeHub) → textAfter, llmDiff, costs.validationRun
    ├── persistValidationResult → UPDATE assistant_runs (stage → routing, textAfter, costs, pipelineStats)
    ├── userSettingsRepository.getTimezone() → timezone (fallback: Europe/Moscow)
    ├── runCommandRun({ assistantId, contextTtlMinutes, textAfter, timezone, onStageChange })
    │     ├── parallel: projectsRepository.listActiveForRouting()
    │     │             + (contextTtlMinutes > 0 ? assistantContextRepository.listRecentInContext() : [])
    │     ├── runRouter (OpenRouter: DS_1214 → DS_1017 → GLM)
    │     │     → RouterOutput { intent, projectId, projectCandidates, searchKeywords }
    │     │
    │     ├── [intent === "unknown"] ──→ возврат { outcome: "ignored", proposal: null }
    │     │
    │     └── [intent === "task.create"]
    │           ├── taskCreateHandler.retrieve → tasksRepository.findSimilarActiveTasks (FTS + pg_trgm, limit 5)
    │           ├── onStageChange("proposing") → persistStageProgress (stage → proposing, costs.commandRouter)
    │           ├── taskCreateHandler.propose → buildCalendar(14d) + LLM #2 (agent_task_create) → TaskCreateLlmOutput
    │           └── validateTaskDraft → CommandProposal (PENDING | NEEDS_CLARIFICATION, warnings, candidates, +12h)
    ├── persistStageProgress → UPDATE assistant_runs (stage → saving, finalCosts, finalPipelineStats)
    └── finalizeAssistantRun (withDbRetry + PostgreSQL transaction)
          ├── UPDATE assistant_runs → status = DONE, stage = done, finalCosts, finalPipelineStats
          ├── [proposal != null] findByRunId → INSERT pending_actions (если ещё не создана)
          ├── INSERT assistant_context (role = USER, onConflictDoNothing)
          ├── [proposal != null] INSERT assistant_context (role = ASSISTANT, onConflictDoNothing)
          └── listWindowIds(20) + archiveOutsideWindow
```

---

## 6. Граничные случаи и обработка ошибок

| Ситуация | Условие возникновения | Поведение кода | Итог для запуска |
|---|---|---|---|
| **Намерение `unknown`** | Router возвращает `intent: "unknown"` | `runCommandRun` сразу завершается без вызова Retrieval, `onStageChange("proposing")` и LLM #2 | `assistant_runs` переходит в `DONE`, в `assistant_context` пишется только `USER`-реплика, запись в `pending_actions` не создаётся |
| **Неполные данные черновика** | Отсутствует `title`, `projectId` или `dueDate` (включая отброшенную невалидную дату) | `validateTaskDraft` заполняет `missingFields`, при пустой `dueDate` сбрасывает `dueTime` и `dateApproximate`, генерирует fallback `clarificationQuestion` при необходимости | Создаётся `pending_action` со статусом `NEEDS_CLARIFICATION` |
| **Выдуманный `projectId` от LLM** | Router вернул UUID, которого нет среди активных проектов | `sanitizeRouterProjects` и `validateTaskDraft` сбрасывают `projectId` в `null` и отфильтровывают невалидных кандидатов | `"projectId"` попадает в `missingFields`, статус `NEEDS_CLARIFICATION` |
| **Похожие активные задачи** | Retrieval нашёл задачи со `score >= 0.25` | Формируются мягкие `payload.warnings` (макс. 3, приоритет `sameOrNearDate` в окне ±2 дня) и `candidates` (`kind: "similar_task"`) | Создание черновика не блокируется |
| **Ошибка поиска похожих задач** | Исключение в `tasksRepository.findSimilarActiveTasks` | Перехватывается в `taskCreateHandler.retrieve`, пишется `console.warn`, возвращается `[]` | Выполнение продолжается без предупреждений о дублях |
| **Отключённая память диалога** | `assistant.contextTtlMinutes === 0` | `runCommandRun` и `listRecentInContext` пропускают запрос к `assistant_context` | В промпты передаётся пустая история |
| **Битый JSON / ошибка Zod от LLM** | Невалидный JSON или несоответствие схеме в `callStructuredLlm` | Выполняется 1 повторный запрос с repair-подсказкой; код `invalid_json` / `invalid_schema` фиксируется в `pipelineStats`, стоимости суммируются | При успехе на 2-й попытке пайплайн продолжается; при провале — `CommandPipelineError("command_failed")` |
| **Таймаут, сбой HTTP или зацикливание стрима** | `ttftTimeoutMs`, `idleTimeoutMs`, HTTP 5xx/429 или `hasStreamRepetitionLoop` | Транзиентные ошибки повторяются через `withRetry`; `llm_stream_loop` (`retryable: false`) сразу передаёт управление следующей модели в `chatCompletionWithFallback` (`DS_1214 → DS_1017 → GLM`) | При успехе резервной модели запуск завершается штатно; при отказе всей цепочки — `command_failed` |
| **Отсутствует промпт в БД** | `promptsRepository.getByName` вернул `null` для `assistant_router` или `agent_task_create` | Выбрасывается `CommandPipelineError("prompt_not_configured")` | `safeFailRun(runId, "prompt_not_configured")`, HTTP/ошибка 500; `textAfter` и прежние `costs` сохранены |
| **Не настроены env провайдера** | `ConfigError` (например, отсутствует `OPENROUTER_API_KEY`) | Не маскируется fallback-цепочкой и пробрасывается в `executeAssistantRun` | `safeFailRun(runId, "command_config_error")`, ошибка 500; `textAfter` и прежние `costs` сохранены |
| **Повтор финальной транзакции (`withDbRetry`)** | Сетевой сбой после коммита или транзиентная ошибка PostgreSQL | Повторная транзакция проверяет `status === "DONE"`, ищет существующий `pending_action` через `findByRunId` (не создаёт дубль) и использует `ON CONFLICT DO NOTHING` по `(run_id, role)` для `assistant_context` | Идемпотентный возврат `{ createdAt, pendingActionId }`; при исчерпании попыток — `safeFailRun(runId, "save_failed")` |
