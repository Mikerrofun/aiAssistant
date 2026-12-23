---

**Дата:** 24.12.2026
**Теги:** #features #voice-step #assistant-run #fallback #costs

---

# VoiceStep V2: инкрементальный прогресс AssistantRun, компактные costs и pipeline_stats, fallback LLM и STT

## 1. Зачем

До VoiceStep V2 прогон «голос/текст → финальный транскрипт» сохранялся в БД одной транзакцией в самом конце: до её завершения строка `assistant_runs` находилась в статусе `PROCESSING` без источника входа, этапа, текстов и стоимости. При сбое `failRun` перезаписывал `text_before` (сбрасывая в `null`, если не передан явно), обнулял `text_after` и `content_hash`, перезаписывал `pipeline_stats`, а таблица `assistant_costs` оставалась без записи. Внешние вызовы не имели fallback: `BASE_CASES.transcriptStep.models` содержал только `deepseek-v4.1-flash`, а `whisperStt` повторял один и тот же запрос к одному провайдеру без разбора `usage`. Записи в БД не были защищены ретраями.

После реализации VoiceStep V2 (включая последующее упрощение формата телеметрии миграцией `0002_slim_pipeline_data.sql`) прогресс пишется инкрементально по этапам (`source`, `stage`, `text_before`, `text_after`, `costs`, `pipeline_stats`), а `failRun` меняет только `status` и `error`, сохраняя уже записанные поля и последний этап. Таблица `assistant_costs` и колонка `assistant_runs.updated_at` удалены: `costs` хранит стоимость этапов (`number | null`) прямо в `assistant_runs`, а `pipeline_stats` — только массивы кодов/сообщений ошибок по этапам (`string[]`). Все операции записи жизненного цикла обёрнуты в `withDbRetry`, а STT и LLM перебирают упорядоченные цепочки провайдеров и моделей из единого реестра. Публичный HTTP-контракт и компактный ответ `{ id, text, createdAt }` не изменились.

## 2. Где/что уже было

Интеграция опирается на существующие слои `apps/api/src` (`app` → `features` → `entities` / `integrations` → `shared`):

- **Точки входа:** Fastify-маршруты `POST /api/voice/transcriptions` (`validateAudioMeta` → `acceptVoiceInput` → `runAssistantRun({ source: "voice", input })`) и `POST /api/assistant/text-inputs` (`acceptTextInput` → `validateTextInputOrThrow` → `runAssistantRun({ source: "text", input })`). Валидация аудио/текста выполняется до создания записи в `assistant_runs`.
- **Чтение истории и настроек моделей:** `GET /api/assistant/runs` и `GET /api/assistant/runs/:id` (`listDoneRuns`, `getDoneRun` поверх `assistantRunsRepository.listDone` / `getDoneById`), а также `GET /api/assistant/models` (`getPublicModelSettings()`, потребляется `apps/web/src/features/assistant-models/lib/api.ts`).
- **Пайплайн обработки текста:** существующий `runValidationRun` (Cleaner → Autofix → проверка `V16` → загрузка prompt `voice_validation` через `deps.prompts` → `runLlmRun` → `runDiffApply` → `finalizeTranscript`) и `hashTranscript` (`sha256` hex). Начальный сид в `apps/api/src/shared/db/seed.ts` создаёт ассистента `main` и промпты `assistant_main` (`fileVersion: "1"`) и `voice_validation` (`fileVersion: "2"`).
- **Контекстное окно:** таблица `assistant_context` с уникальным частичным индексом `assistant_context_run_unique_idx` (`run_id WHERE run_id IS NOT NULL`), константа `CONTEXT_WINDOW_LIMIT = 20` и методы `assistantContextRepository` (`insertInContext`, `listWindowIds`, `archiveOutsideWindow`). Повторная реализация управления окном не потребовалась.
- **Низкоуровневый транспорт и ошибки:** `chatCompletion` (SSE-стриминг с TTFT/idle-таймаутами, разбором `usage` и внутренним `withRetry`), общие `withRetry`, `isRetryableError`, классы ошибок `AppError`, `ConfigError`, `TranscriptPipelineError`, `AdapterError`.
- **Граница БД:** `voice-run`, `validation-run`, `llm-run`, Cleaner, Autofix и DiffApply не выполняют записей в БД; единственное обращение к БД внутри пайплайна — чтение промпта через переданный `deps.prompts` (по умолчанию `promptsRepository`).

## 3. Архитектура

### Структура модулей

```text
VoiceStep V2 (apps/api/src)
├── app/routes                          — HTTP-транспорт и валидация входа до создания run
│   ├── voice.routes.ts                 — multipart audio/durationMs → acceptVoiceInput
│   ├── text.routes.ts                  — JSON text → acceptTextInput
│   ├── runs.routes.ts                  — чтение DONE-прогонов
│   └── models.routes.ts                — публичный контракт реестра моделей
├── features/assistant/assistant-run    — оркестратор и единственная граница записи в БД
│   ├── index.ts                        — runAssistantRun, observer STT, сбор costs и pipelineStats
│   └── model/
│       ├── config.ts                   — ASSISTANT_KEY, ASSISTANT_RUN_SOURCE, ASSISTANT_RUN_STAGE
│       ├── process-run.ts              — getMainAssistantOrThrow, createProcessingRunOrThrow, safeFailRun
│       └── persist-run.ts              — persistSpeechToTextResult, persistValidationResult, finalizeAssistantRun
├── features/assistant/voice-input      — обработка входа без записей в БД
│   ├── index.ts                        — фасады acceptVoiceInput / acceptTextInput
│   ├── model/accept-voice-input.ts     — выбор STT-адаптера (по умолчанию whisperStt)
│   ├── voice-run/                      — ветвление voice/text, вызов observer, hasLetters, вызов validation-run
│   └── validation-run/                 — Cleaner → Autofix → V16 → prompt → llm-run → diff-apply → finalizeTranscript
│       └── llm-run/                    — repair-цикл, guard, учёт usage/attemptedModels/usageByModel
├── features/assistant/models           — единый источник правды по моделям, цепочкам и типам телеметрии
│   ├── registry.ts                     — MODEL_PROVIDERS, MODEL_CATALOG, BASE_CASES, STT_ROUTING_PROVIDERS, STT_CHAIN
│   └── types.ts                        — LlmUsage, LlmUsageTotals, AssistantStageKey, AssistantCostBreakdown, PipelineStats
├── entities                            — SQL-репозитории и доменные типы
│   ├── assistant-run/                  — createProcessing, updateAfterSpeechToText, updateAfterValidation, failRun, listDone, getDoneById
│   └── assistant-context/              — insertInContext (onConflictDoNothing), listWindowIds, archiveOutsideWindow
├── integrations                        — адаптеры внешних API
│   ├── llm/openai-compatible-llm.ts    — chatCompletion (1 модель + withRetry), chatCompletionWithFallback, claudeHubLlm
│   └── stt/whisper-stt.ts              — последовательный перебор STT_CHAIN, парсинг ответа и usage
└── shared                              — инфраструктура
    ├── db/schema/assistant.ts          — таблицы assistants, assistant_runs, assistant_context
    └── lib/{env,retry,errors}.ts       — getLlmConfigForModel, getSttConfig, withDbRetry, isRetryableDbError
```

### Ответственность и контракты модулей

|Модуль / функция|Ответственность|Принимает → возвращает|Взаимодействия|
|---|---|---|---|
|`runAssistantRun`|Ведёт жизненный цикл прогона, аккумулирует `costs`, собирает `pipelineStats`, маппит ошибки в `AppError`|`AssistantRunInput` → `Promise<AssistantRunResult>`|`getMainAssistantOrThrow`, `createProcessingRunOrThrow`, `runVoiceRun`, `persist*`, `finalizeAssistantRun`, `safeFailRun`|
|`createProcessingRunOrThrow`|Создаёт строку `PROCESSING` с ретраями|`(assistantId, { source, stage, textBefore })` → `Promise<string>` (`runId`)|`withDbRetry`, `assistantRunsRepository.createProcessing`|
|`persistSpeechToTextResult`|Фиксирует результат STT и стоимость до проверки букв|`(runId, { textBefore, costs })` → `Promise<void>`|`withDbRetry`, `assistantRunsRepository.updateAfterSpeechToText`|
|`persistValidationResult`|Фиксирует текст после ValidationRun, `llm_diff`, `pipeline_stats` и полные `costs` до финальной транзакции|`(runId, PersistValidationResultInput)` → `Promise<void>`|`withDbRetry`, `assistantRunsRepository.updateAfterValidation`|
|`finalizeAssistantRun`|Идемпотентно переводит run в `DONE`, добавляет запись в `assistant_context` и архивирует записи вне окна 20|`FinalizeAssistantRunInput` → `Promise<{ createdAt: Date }>`|`withDbRetry`, DB-транзакция, `assistantContextRepository`|
|`safeFailRun`|Best-effort перевод в `FAILED` с ретраями без подмены исходной ошибки клиенту|`(runId, error)` → `Promise<void>`|`withDbRetry`, `assistantRunsRepository.failRun`|
|`runVoiceRun`|Выполняет STT (для `voice`), вызывает observer, проверяет `hasLetters`, запускает ValidationRun|`VoiceRunInput` → `Promise<VoiceRunResult>`|`transcribeVoiceInput`, `observers?.onTranscript`, `runValidationRun`|
|`runValidationRun`|Запускает Cleaner → Autofix → `V16` → prompt → LLM → DiffApply и формирует компактные `costs`/`pipelineStats`|`(rawText, deps?)` → `Promise<ValidationRunResult>`|`runCleanup`, `runAutofix`, `deps.prompts.getByName`, `runLlmRun`, `runDiffApply`, `finalizeTranscript`|
|`runLlmRun`|Выполняет repair-цикл, проверяет схему и guard, собирает `usage`, `usageByModel`, `attemptedModels`, `fallbackUsed`|`RunLlmRunInput` → `Promise<LlmRunResult>`|`input.callModel` (`claudeHubLlm`), `checkResponse`, `applyReplaceEdits`, `checkTranscriptGuard`|
|`chatCompletionWithFallback`|Перебирает цепочку LLM-моделей с изоляцией `ConfigError`|`({ messages }, complete?, models?)` → `Promise<ChatCompletionResult>`|`getLlmConfigForModel`, `chatCompletion`|
|`whisperStt.transcribeAudio`|Перебирает `STT_CHAIN` без повторов провайдера сверх `candidate.attempts`, собирает ошибки и `usage`|`SttInput` → `Promise<SttTranscriptionResult>`|`getSttConfig`, `fetch` к OpenRouter `/audio/transcriptions`|
|`withDbRetry`|Повторяет DB-запись при транзиентных сбоях соединения/недоступности|`(() => Promise<T>)` → `Promise<T>`|`withRetry` (`attempts: 3`, `delayMs: 1000`), `isRetryableDbError`|

### Архитектурные инварианты

1. **Единственная граница персистентности:** все записи жизненного цикла run инициируются только из `features/assistant/assistant-run`. Модули обработки (`voice-run`, `validation-run`, `llm-run`, Cleaner, Autofix, DiffApply) пригодны для запуска вне БД (например, в бенчмарках и тестах).
2. **Разделение транспортного fallback и логического repair:**
   - транспортные сбои (HTTP 4xx/5xx, таймауты, пустой ответ, обрыв потока) обрабатывают адаптеры: `chatCompletionWithFallback` (LLM) и `whisperStt.transcribeAudio` (STT);
   - логические ошибки ответа LLM (невалидный JSON, схема, guard, доля применённых правок `<= 0.7`) не переключают модель, а уходят в repair-цикл `runLlmRun`, где каждая новая итерация снова стартует с primary-модели цепочки.
3. **Разделение диагностических и сохраняемых структур:** в памяти `SttTranscriptionResult`, `CompletedSpeechToTextStep` и `LlmRunResult` сохраняют расширенную телеметрию (`modelId`, `routingProvider`, `requests`, `attemptedProviders`, `attemptedModels`, `fallbackUsed`, `usage`, `usageByModel`, `attempts`, `repairUsed`, `reasoningChars`), но в БД (`assistant_runs.costs` и `assistant_runs.pipeline_stats`) попадают только плоская стоимость по этапам (`number | null`) и списки ошибок (`string[]`).
4. **Единая точка настройки цепочек:** модели, провайдеры и порядок fallback объявлены только в `features/assistant/models/registry.ts`; адаптеры и `shared/lib/env.ts` не содержат захардкоженных ID моделей.

### Жизненный цикл и переходы состояний `assistant_runs`

Значение `stage` указывает текущий или последний достигнутый этап. При переходе в `FAILED` колонка `stage` не меняется — по ней определяется место сбоя.

```text
voice: INSERT → status=PROCESSING, stage=stt, text_before=null, costs={}
                  ├── сбой STT             → status=FAILED, stage=stt, error=stt_failed
                  ├── сбой observer (БД)   → status=FAILED, stage=stt, error=pipeline_failed
                  └── STT ok + observer    → status=PROCESSING, stage=validation, text_before=<текст>, costs={ speechToText }

text:  INSERT → status=PROCESSING, stage=validation, text_before=<вход>, costs={}

далее (общий путь от stage=validation):
                  ├── !hasLetters(rawText) → status=FAILED, stage=validation, error=empty_transcript
                  ├── V16 / empty_text     → status=FAILED, stage=validation, error=empty_text
                  ├── нет prompt           → status=FAILED, stage=validation, error=prompt_not_configured
                  ├── ConfigError / прочее → status=FAILED, stage=validation, error=pipeline_failed
                  ├── сбой updateValidation→ status=FAILED, stage=validation, error=save_failed
                  └── updateAfterValidation→ status=PROCESSING, stage=saving, text_after, llm_diff, prompt_version, content_hash, pipeline_stats, costs
                                               ├── сбой транзакции → status=FAILED, stage=saving, error=save_failed
                                               └── транзакция ok   → status=DONE, stage=done, error=null (+ assistant_context)
```

## 4. Реализация

### 4.1 Схема БД, типы и миграции

В `assistant_runs` используются текстовые (не pg-enum) колонки `source` и `stage`, чтобы добавлять новые значения без миграции enum-типа; допустимые значения ограничены TypeScript-типами `AssistantRunSource` (`"voice" | "text"`) и `AssistantRunStage` (`"stt" | "validation" | "saving" | "done"`) из `apps/api/src/entities/assistant-run/model/types.ts` и константами `ASSISTANT_RUN_SOURCE` / `ASSISTANT_RUN_STAGE` (`apps/api/src/features/assistant/assistant-run/model/config.ts`).

```ts
// apps/api/src/shared/db/schema/assistant.ts
export const assistantRuns = pgTable(
  "assistant_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assistantId: uuid("assistant_id")
      .notNull()
      .references(() => assistants.id, { onDelete: "restrict" }),
    source: text("source").$type<AssistantRunSource | null>(),
    stage: text("stage").$type<AssistantRunStage | null>(),
    promptVersion: text("prompt_version"),
    status: assistantRunStatusEnum("status").notNull().default("PROCESSING"),
    textBefore: text("text_before"),
    textAfter: text("text_after"),
    llmDiff: jsonb("llm_diff").$type<{ input: string; replace: string }[] | null>(),
    contentHash: text("content_hash"),
    error: text("error"),
    pipelineStats: jsonb("pipeline_stats").$type<PipelineStats | null>(),
    costs: jsonb("costs").$type<AssistantCostBreakdown>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  /* indexes: (assistantId, createdAt desc), (contentHash) */
);
```

Компактные типы телеметрии этапов:

```ts
// apps/api/src/features/assistant/models/types.ts
export type AssistantStageKey = "speechToText" | "validationRun";

export type AssistantCostBreakdown = Partial<Record<AssistantStageKey, number | null>>;

export type PipelineStats = Partial<Record<AssistantStageKey, string[]>>;
```

Схема приведена к текущему виду двумя миграциями (применяются владельцем окружения через `apps/api/src/scripts/migrate.ts`, приложение миграции автоматически не запускает):

- `apps/api/drizzle/0001_voice_step_v2.sql` — добавляет `source`, `stage` и `costs jsonb DEFAULT '{}'::jsonb NOT NULL`; заполняет `source` из `pipeline_stats->>'inputSource'` (`'voice'`/`'text'`) и `stage = 'done'` для строк `DONE`; в блоке `DO $$` проверяет `to_regclass('public.assistant_costs')`, переносит старые `costs` по `run_id` и выполняет `DROP TABLE assistant_costs`; удаляет `assistant_runs.updated_at` (`updated_at` у `assistants` и `prompts` сохраняются).
- `apps/api/drizzle/0002_slim_pipeline_data.sql` — переводит старые объектные записи в `costs` к числу `costUsd` (или `null`); преобразует прежний `pipeline_stats` с ключом `llm` в `{ validationRun: string[] }` (объединяя `llm.errorCode` и массив `llm.errors`, схлопывая пустой результат в `NULL`); очищает в `NULL` устаревшие записи, содержащие ключ `version`.

Репозиторий `apps/api/src/entities/assistant-run/api/assistant-runs.repository.ts`:

- `createProcessing(input)` вставляет строку с `status: "PROCESSING"`, `source`, `stage`, `textBefore`, `costs: {}` и возвращает созданную запись.
- `updateAfterSpeechToText(id, input)` и `updateAfterValidation(id, input)` обновляют строку с условием `id = runId AND status = 'PROCESSING'` и `.returning({ id })`; при пустом результате бросают `Error("run_not_processing")`.
- `failRun(id, { error })` меняет только `status: "FAILED"` и `error` с тем же условием `status = 'PROCESSING'`; количество затронутых строк не проверяется.
- `listDone` и `getDoneById` сохранены без изменения контракта.

### 4.2 Оркестратор `runAssistantRun` и инкрементальная запись прогресса

`runAssistantRun` (`apps/api/src/features/assistant/assistant-run/index.ts`) — центральный сценарий, связывающий БД и бессостоятельный пайплайн:

```ts
// apps/api/src/features/assistant/assistant-run/index.ts
function getPipelineStats(voiceRun: VoiceRunResult): PipelineStats | null {
  const stats: PipelineStats = { ...voiceRun.steps.validationRun.pipelineStats };
  const speechToText = voiceRun.steps.speechToText;
  if (speechToText.status === "completed" && speechToText.errors.length > 0) {
    stats.speechToText = speechToText.errors;
  }
  return Object.keys(stats).length > 0 ? stats : null;
}

export async function runAssistantRun(input: AssistantRunInput): Promise<AssistantRunResult> {
  const assistant = await getMainAssistantOrThrow();
  const source = input.source === "voice" ? ASSISTANT_RUN_SOURCE.voice : ASSISTANT_RUN_SOURCE.text;
  const runId = await createProcessingRunOrThrow(assistant.id, {
    source,
    stage: input.source === "voice" ? ASSISTANT_RUN_STAGE.stt : ASSISTANT_RUN_STAGE.validation,
    textBefore: input.source === "text" ? input.input.text : null,
  });

  const costs: AssistantCostBreakdown = {};
  const observers: VoiceRunObservers = {
    onTranscript: async (event) => {
      costs.speechToText = event.speechToText.usage.costUsd;
      await persistSpeechToTextResult(runId, {
        textBefore: event.transcript,
        costs: { ...costs },
      });
    },
  };
  /* try { voiceRun = await runVoiceRun(toVoiceRunInput(input, observers)); } catch { ... } */
```

Поведение этапов записи:

|Момент|Функция|Записываемые колонки (guard: `id = runId AND status = 'PROCESSING'`)|
|---|---|---|
|Инициализация (`voice`)|`createProcessingRunOrThrow`|`INSERT`: `status='PROCESSING'`, `source='voice'`, `stage='stt'`, `text_before=null`, `costs={}`|
|Инициализация (`text`)|`createProcessingRunOrThrow`|`INSERT`: `status='PROCESSING'`, `source='text'`, `stage='validation'`, `text_before=<вход>`, `costs={}`|
|STT вернул текст (`voice`)|`persistSpeechToTextResult`|`stage='validation'`, `text_before=<транскрипт>`, `costs={ speechToText: costUsd \| null }`|
|ValidationRun `ok`|`persistValidationResult`|`stage='saving'`, `text_after`, `llm_diff`, `prompt_version` (`validationRun.promptVersion ?? "1"`), `content_hash` (`hashTranscript(textAfter)`), `pipeline_stats`, `costs={ ...costs, ...validationRun.costs }`|
|Финализация|`finalizeAssistantRun`|транзакция: `status='DONE'`, `stage='done'`, `error=null`; вставка `assistant_context`; архивация вне окна 20|
|Сбой на любом шаге|`safeFailRun` → `failRun`|`status='FAILED'`, `error=<код>`|

Особенности накопления и записи:

- **Перезапись `costs` целиком:** merge на стороне SQL не используется. Локальный объект `costs` хранится в памяти `runAssistantRun`; observer записывает `{ speechToText }`, а `persistValidationResult` отправляет `{ ...costs, ...validationRun.costs }`.
- **Ранняя запись перед финализацией:** `text_after`, `llm_diff`, `pipeline_stats` и стоимость LLM попадают в БД до финальной транзакции; при падении финализации они остаются в строке со `stage='saving'`.
- **Текстовый вход:** `toVoiceRunInput` не передаёт `observers` при `source === "text"`, поэтому `updateAfterSpeechToText` не вызывается.
- **`pipeline_stats.speechToText`:** записывается только внутри `persistValidationResult` (при `validationRun.outcome === "ok"`). Если STT сработал со второй попытки (накопив `speechToText.errors`), но прогон затем упал на `empty_transcript`, `empty_text` или `prompt_not_configured`, ошибки STT в `pipeline_stats` не попадают.
- **Ошибки создания и финализации:** любой сбой `createProcessingRunOrThrow` превращается в `AppError("service_unavailable", 503)`. Сбои `persistValidationResult` и `finalizeAssistantRun` переводят run в `FAILED` с `error = "save_failed"` и бросают `AppError("save_failed", 500)`. `safeFailRun` перехватывает и логирует сбой самой записи `FAILED`, чтобы клиент всегда получал исходный код ошибки сценария.

Финальная транзакция:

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
        })
        .where(and(eq(assistantRuns.id, input.runId), eq(assistantRuns.status, "PROCESSING")))
        .returning({ createdAt: assistantRuns.createdAt });

      let createdAt = updated?.createdAt;
      if (!createdAt) {
        const [existing] = await tx
          .select({ createdAt: assistantRuns.createdAt, status: assistantRuns.status })
          .from(assistantRuns)
          .where(eq(assistantRuns.id, input.runId))
          .limit(1);
        if (!existing || existing.status !== "DONE") {
          throw new Error("run_not_processing");
        }
        createdAt = existing.createdAt;
      }

      await assistantContextRepository.insertInContext(tx, {
        assistantId: input.assistantId,
        runId: input.runId,
        text: input.textAfter,
      });

      const keepIds = await assistantContextRepository.listWindowIds(tx, input.assistantId, CONTEXT_WINDOW_LIMIT);
      await assistantContextRepository.archiveOutsideWindow(tx, input.assistantId, keepIds);

      return { createdAt };
    }),
  );
}
```

Ветка `if (!createdAt)` обеспечивает идемпотентность при повторе транзакции `withDbRetry`: если предыдущая попытка уже закоммитила `DONE`, но ответ оборвался, `UPDATE` не находит строку в `PROCESSING`, повторный `SELECT` читает `createdAt` существующей `DONE`-записи, а `insertInContext` использует `.onConflictDoNothing()` поверх уникального частичного индекса `assistant_context_run_unique_idx`.

### 4.3 Наблюдатель STT в `runVoiceRun`

Для `source: "voice"` вход `VoiceRunInput` принимает необязательный `observers?: VoiceRunObservers` с коллбеком `onTranscript?(event: VoiceTranscriptEvent)`. Событие содержит `transcript` и `speechToText: CompletedSpeechToTextStep` (`status: "completed"`, `transcript`, `modelId`, `providerId`, `routingProvider`, `usage`, `requests`, `attemptedProviders`, `errors`).

```ts
// apps/api/src/features/assistant/voice-input/voice-run/index.ts
// Runs before the hasLetters check so empty transcripts still persist text_before and STT cost.
await input.observers?.onTranscript?.({ transcript: rawText, speechToText: completed });
```

Порядок вызовов в `runVoiceRun`:

1. `transcribeVoiceInput` (`model/accept-voice-input.ts`) делегирует `input.stt ?? whisperStt`, прокидывая `{ audio, mimeType, durationMs }`. Любое исключение заворачивается в `VoiceRunError("stt_failed")`.
2. Формируется `CompletedSpeechToTextStep` и вызывается `observers?.onTranscript`. Ошибка внутри observer не перехватывается локально — она пробрасывается в общий `catch` оркестратора (`pipeline_failed`, HTTP `500`).
3. Выполняется `hasLetters(rawText)`; при отсутствии букв выбрасывается `VoiceRunError("empty_transcript", rawText)`, но `text_before` и `costs.speechToText` уже записаны в БД.
4. Запускается `runValidationRun(rawText, input.deps)`.

Для `source: "text"` `stt` получает `{ status: "skipped", transcript: null }`, observer не вызывается. Так как `observers` необязателен, бенчмарки и тесты вызывают `runVoiceRun` без БД.

### 4.4 Ретраи записей в БД (`withDbRetry`)

```ts
// apps/api/src/shared/lib/retry.ts
const RETRYABLE_DB_CODES = new Set(["57P01", "57P02", "57P03", "53300"]);

export function isRetryableDbError(error: unknown): boolean {
  if (error instanceof ConfigError) return false;

  for (const code of [getErrorCode(error), getCauseCode(error)]) {
    if (!code) continue;
    if (code.startsWith("08")) return true;
    if (RETRYABLE_DB_CODES.has(code) || RETRYABLE_CODES.has(code)) return true;
  }

  return isRetryableError(error);
}

export async function withDbRetry<T>(operation: () => Promise<T>): Promise<T> {
  return withRetry(operation, {
    attempts: 3,
    delayMs: 1000,
    shouldRetry: isRetryableDbError,
  });
}
```

- `isRetryableDbError` проверяет `error.code` и `error.cause.code`: класс PostgreSQL `08*` (ошибки соединения), `57P01`–`57P03` (остановка/восстановление сервера), `53300` (лимит соединений) и сетевые коды Node (`ECONNRESET`, `ETIMEDOUT`, `ENOTFOUND`, `EAI_AGAIN`, `ECONNREFUSED`, `EPIPE`, `UND_ERR_CONNECT_TIMEOUT`, `UND_ERR_SOCKET`, `ABORT_ERR`). При отсутствии совпадения делегирует `isRetryableError` (`AdapterError.retryable`, HTTP `408`/`429`/`5xx`, `AbortError`/`TimeoutError`, сообщения с `fetch failed` / `timeout`).
- Нарушения ограничений БД и прикладные ошибки вроде `run_not_processing` не ретраятся. Перед каждой повторной попыткой `withRetry` пишет `console.warn("[retry] attempt ...")`.
- В `withDbRetry` обёрнуты **только записи** жизненного цикла: `createProcessing`, `updateAfterSpeechToText`, `updateAfterValidation`, транзакция `finalizeAssistantRun` и `failRun`. Чтения (`getMainAssistantOrThrow`, `promptsRepository.getByName`, `listDone`, `getDoneById`) и вызовы STT/LLM не оборачиваются.

### 4.5 Реестр моделей и конфигурация

`apps/api/src/features/assistant/models/registry.ts` задаёт провайдеров, каталог моделей и обе цепочки fallback:

- `MODEL_PROVIDERS`: `openrouter` (`OPENROUTER_BASE_URL` с fallback `https://openrouter.ai/api/v1`, `OPENROUTER_API_KEY`) и `claudehub` (`CLAUDEHUB_BASE_URL`, `CLAUDEHUB_API_KEY`).
- `MODEL_CATALOG`:
  - STT (`openrouter`): `openai/whisper-large-v3`, `openai/whisper-large-v3-turbo`;
  - LLM (`claudehub`): `deepseek-v4.1-flash-1017` (заменила `deepseek-v4.1-flash`), `Qwen-3.8-Max`, `kimi-k3.1-pro`.
- `BASE_CASES.transcriptStep.models`: `[deepseek-v4.1-flash-1017, Qwen-3.8-Max, kimi-k3.1-pro]`.
- `STT_ROUTING_PROVIDERS`: `deepinfra` (`DeepInfra`), `together` (`Together`).
- `STT_CHAIN`: упорядоченный список кандидатов `{ model, provider, attempts }`.

В `apps/api/src/shared/lib/env.ts` (реэкспортируется через `integrations/llm/config.ts` и `integrations/stt/config.ts`):

- `getLlmConfigForModel(model)` собирает `LlmConfig` под конкретный `ModelDefinition` (URL и ключ выбираются по `model.providerId`, `model` — `model.id`). Дефолты env: `LLM_TEMPERATURE=0`, `LLM_MAX_TOKENS=4096`, `LLM_TTFT_TIMEOUT_MS=120000`, `LLM_IDLE_TIMEOUT_MS=60000`, `LLM_MAX_REPAIR_ATTEMPTS=3`, `LLM_MAX_EDITS=200`, `LLM_MAX_EDIT_LENGTH=2000`, `LLM_COST_PER_MILLION_TOKENS_USD=0.4`, `LLM_REASONING_EFFORT="medium"`, `LLM_JSON_MODE="json_object"` (`""` или `"none"` отключают `response_format`). Прежний `getLlmConfig()` делегирует `BASE_CASES.transcriptStep.models[0]`. Отсутствие ключа или URL бросает `ConfigError`.
- `getSttConfig()` возвращает только параметры OpenRouter (`baseUrl`, `apiKey`, `language` по умолчанию `"ru"`, `timeoutMs` по умолчанию `60_000`). Модель и routing-провайдер берутся из `STT_CHAIN`.
- `getPublicModelSettings()` сохраняет форму `{ providers, models, cases, transcriptionModel }`, где `transcriptionModel` — `openai/whisper-large-v3`, а `cases[0].models` содержит все три ID цепочки `transcriptStep`.

### 4.6 Цепочка LLM, `runLlmRun` и `runValidationRun`

`chatCompletion` (`apps/api/src/integrations/llm/openai-compatible-llm.ts`) выполняет SSE-запрос к `${config.baseUrl}/chat/completions` для одной модели внутри `withRetry` (3 попытки, пауза 1 с), контролирует таймауты `ttft` (до первого content/reasoning-чанка) и `idle` (между чанками). Стоимость в `usageFromChunk` берётся из `value.cost`, а при отсутствии оценивается по формуле `((promptTokens + completionTokens) / 1_000_000) * config.costPerMillionTokensUsd`.

Адаптер `claudeHubLlm` указывает на `chatCompletionWithFallback`:

```ts
// apps/api/src/integrations/llm/openai-compatible-llm.ts
export async function chatCompletionWithFallback(
  input: { messages: ChatMessage[] },
  complete: LlmCompletionFn = (messages, config) => chatCompletion({ messages, config }),
  models: readonly ModelDefinition[] = BASE_CASES.transcriptStep.models,
): Promise<ChatCompletionResult> {
  if (models.length === 0) {
    throw new ConfigError("Не задана цепочка LLM-моделей transcriptStep");
  }

  const attemptedModels: string[] = [];
  let lastError: unknown;

  for (let index = 0; index < models.length; index++) {
    const model = models[index];
    attemptedModels.push(model.id);
    try {
      const config = getLlmConfigForModel(model);
      const result = await complete(input.messages, config);
      return {
        ...result,
        model: result.model ?? model.id,
        attemptedModels: [...attemptedModels],
        fallbackUsed: index > 0,
      };
    } catch (error) {
      if (error instanceof ConfigError) throw error;
      lastError = error;
    }
  }

  throw lastError ?? new Error("llm_unavailable");
}
```

Взаимодействие с `runLlmRun` (`apps/api/src/features/assistant/voice-input/validation-run/llm-run/index.ts`):

- Каждая итерация repair-цикла (до `config.maxRepairAttempts`, по умолчанию 3) вызывает `input.callModel({ messages })`, начиная перебор цепочки заново с primary-модели.
- `ConfigError` из `callModel` пробрасывается напрямую (не переключает модель и не превращается в `llm_unavailable`).
- Любая другая ошибка `callModel` завершает `runLlmRun` со статусом `"partial"` (если уже были принятые правки) или `"reverted"` и `errorCode: "llm_unavailable"`, сохраняя накопленные `acceptedEdits`, `usage`, `usageByModel`, `attemptedModels`, `fallbackUsed`, `lastErrors` и `lastModel`.
- По успешным ответам накапливаются суммарный `usage`, разбивка `usageByModel` (ключ `response.model ?? lastModel ?? "unknown"`), дедуплицированный список `attemptedModels` и флаг `fallbackUsed` (`true`, если `response.fallbackUsed` или `attemptedModels.length > 1`).

Сборка результата в `runValidationRun` (`apps/api/src/features/assistant/voice-input/validation-run/index.ts`):

- При нарушении `V16` после Cleaner/Autofix (в тексте нет ни одной буквы по `/\p{L}/u`) возвращается `outcome: "empty_text"` без чтения prompt и вызова LLM (`costs: {}`, `pipelineStats: {}`, `promptVersion: null`).
- Если промпт `voice_validation` отсутствует в таблице `prompts`, выбрасывается `TranscriptPipelineError("prompt_not_configured")`.
- После `runLlmRun` вызывается `runDiffApply(autofix.text, llmRun)`: при `llmRun.edits === null` или если после применения правок в тексте не осталось букв, `diffApply` возвращает `outcome: "reverted"`, `textAfter = autofix.text`, `diff = null`.
- `llmErrorCode` получает `"llm_emptied_text"`, когда `diffApply.outcome === "reverted" && llmRun.edits !== null`; иначе сохраняется `llmRun.errorCode`.
- В БД-совместимые поля результата попадает только плоский срез: `costs = { validationRun: llmRun.usage.costUsd }` и `pipelineStats = errors.length > 0 ? { validationRun: [...new Set(errors)] } : {}`, где `errors` объединяет `llmErrorCode` и `llmRun.errors`. Расширенные поля `llmRun` (`model`, `attemptedModels`, `fallbackUsed`, `usageByModel`, `attempts`, `repairUsed`, `reasoningChars`) остаются в памяти на объекте `ValidationRunResult.steps.llmRun` и в БД не пишутся.

### 4.7 Цепочка STT и разбор ответа (`whisper-stt.ts`)

```ts
// apps/api/src/features/assistant/models/registry.ts
export const STT_CHAIN: readonly SttRoutingCandidate[] = [
  { model: MODEL_CATALOG["openai/whisper-large-v3"], provider: "deepinfra", attempts: 1 },
  { model: MODEL_CATALOG["openai/whisper-large-v3"], provider: "together", attempts: 1 },
  { model: MODEL_CATALOG["openai/whisper-large-v3-turbo"], provider: "deepinfra", attempts: 1 },
];
```

`whisperStt.transcribeAudio` (`apps/api/src/integrations/stt/whisper-stt.ts`) запрашивает `getSttConfig()` один раз до цикла и последовательно обходит `STT_CHAIN`, делая `Math.max(1, Math.floor(candidate.attempts))` запросов на кандидата (сейчас по 1; общий `withRetry` убран, чтобы сразу менять провайдера):

- **Формат запроса:** `POST ${config.baseUrl}/audio/transcriptions` с JSON-телом `{ model, input_audio: { data: base64, format }, language?, response_format: "json", provider: { only: [candidate.provider], allow_fallbacks: false } }`. Фиксацию провайдера формирует `buildSttProviderPreference`. `format` определяется по базовому MIME (`audio/webm` → `webm`, `audio/ogg` → `ogg`, `audio/mp4` → `m4a`, `audio/mpeg` → `mp3`, `audio/wav` → `wav`, иначе `webm`).
- **Ошибки кандидата:** таймаут (`AbortController`, `config.timeoutMs` = 60 000 мс) даёт `AdapterError("stt_timeout", ..., { retryable: true })`; не-2xx — `AdapterError("stt_http_error", ..., { status })`; пустое тело или пустой `parsed.text?.trim()` — `AdapterError("empty_stt_response", ..., { retryable: true })`. Любая ошибка внутри цикла добавляется в `errors` через `sttErrorLabel(error)` (`AdapterError.code`, `Error.message` или `"stt_error"`) и переводит цикл к следующему кандидату/попытке.
- **Метаданные результата:** `requests` считает общее число выполненных HTTP-запросов, `attemptedProviders` хранит уникальный список опробованных routing-провайдеров, `errors` — коды/сообщения всех неуспешных попыток перед успехом. Если все кандидаты исчерпаны, выбрасывается `lastError ?? new AdapterError("stt_failed", ...)`.
- **Разбор тела и `usage`:** `parseTranscriptBody` читает JSON `{ text, usage }`; если тело не JSON или распарсилось не в объект, трактует весь `body` как обычный текст без `usage`. `parseSttUsage(value, durationMs)` принимает альтернативные имена полей:
  - стоимость: `cost` / `cost_usd` / `total_cost`;
  - токены: `prompt_tokens` / `input_tokens`, `completion_tokens` / `output_tokens`, `reasoning_tokens` / `completion_tokens_details.reasoning_tokens`;
  - длительность: `seconds` / `duration` / `duration_seconds` / `audio_seconds` с fallback на `durationMs / 1000`.
  Нечисловые, пустые строковые, `NaN`, `Infinity` и отрицательные значения преобразуются в `null` без падения прогона.

### 4.8 API и внешние контракты

Обработчик ошибок в `apps/api/src/app/app.ts` возвращает для `AppError` JSON `{ error: { code, message } }` с `error.statusCode`. Ошибки multipart-лимитов (`FST_REQ_FILE_TOO_LARGE`, `FST_FILES_LIMIT`, `FST_PARTS_LIMIT`) маппятся в `400 invalid_audio`, необработанные исключения — в `500 internal_error`.

|Endpoint|Вход|Ответ при успехе|Ошибки|
|---|---|---|---|
|`POST /api/voice/transcriptions`|`multipart/form-data`: файл `audio` (до 20 МБ, MIME `webm/ogg/mp4/mpeg/wav`), опционально `durationMs` (до 5 мин)|`{ id, text, createdAt }`|`400 invalid_audio`, `422 empty_transcript` / `empty_text`, `502 stt_failed`, `500 prompt_not_configured` / `pipeline_failed` / `save_failed`, `503 service_unavailable` / `assistant_not_configured`|
|`POST /api/assistant/text-inputs`|JSON `{ text }` (строка с буквами, до 10 000 символов)|`{ id, text, createdAt }`|`400 invalid_text`, `422 empty_text`, `500 prompt_not_configured` / `pipeline_failed` / `save_failed`, `503 service_unavailable` / `assistant_not_configured`|
|`GET /api/assistant/models`|—|`{ providers, models, cases, transcriptionModel }`|—|
|`GET /api/assistant/runs?limit=50`|`limit` (`1..200`)|`{ runs: AcceptedRun[] }`|`400 invalid_limit`, `503 service_unavailable` / `assistant_not_configured`|
|`GET /api/assistant/runs/:id`|UUID `id`|`{ run: AcceptedRun }`|`404 run_not_found`, `503 service_unavailable` / `assistant_not_configured`|

## 5. Потоки данных

### Голосовой вход (`source: "voice"`)

```text
POST /api/voice/transcriptions (multipart: audio, durationMs?)
    ↓ validateAudioMeta() — иначе 400 invalid_audio
acceptVoiceInput(input) → runAssistantRun({ source: "voice", input })
    ↓ getMainAssistantOrThrow() → assistant
    ↓ createProcessingRunOrThrow(assistant.id, { source: "voice", stage: "stt", textBefore: null })
    │   └── withDbRetry → INSERT assistant_runs (PROCESSING, costs={}) → runId
    ↓
runVoiceRun({ source: "voice", audio, mimeType, durationMs, observers })
    ├── transcribeVoiceInput() → whisperStt.transcribeAudio()
    │       ├── 1. whisper-large-v3 @ deepinfra       (ошибка → errors.push)
    │       ├── 2. whisper-large-v3 @ together        (ошибка → errors.push)
    │       ├── 3. whisper-large-v3-turbo @ deepinfra (ошибка → throw lastError → VoiceRunError("stt_failed"))
    │       └── успех → SttTranscriptionResult { text, modelId, routingProvider, usage, requests, attemptedProviders, errors }
    ├── observers.onTranscript({ transcript, speechToText })
    │       └── costs.speechToText = usage.costUsd
    │           └── persistSpeechToTextResult(runId, { textBefore, costs })
    │               └── withDbRetry → UPDATE stage='validation', text_before, costs
    ├── hasLetters(rawText) — иначе VoiceRunError("empty_transcript", rawText)
    └── runValidationRun(rawText, deps)
            ├── runCleanup → runAutofix → hasViolation("V16")? → outcome="empty_text"
            ├── deps.prompts.getByName("voice_validation") — иначе TranscriptPipelineError("prompt_not_configured")
            ├── runLlmRun({ text, promptText, callModel: claudeHubLlm })
            │       └── цикл repair (до maxRepairAttempts): каждый вызов → chatCompletionWithFallback
            │               ├── 1. deepseek-v4.1-flash-1017 (chatCompletion: до 3 retry)
            │               ├── 2. Qwen-3.8-Max             (chatCompletion: до 3 retry)
            │               └── 3. kimi-k3.1-pro            (chatCompletion: до 3 retry)
            │       └── LlmRunResult { status, edits, errorCode, errors, usage, usageByModel, attemptedModels, fallbackUsed }
            ├── runDiffApply(autofix.text, llmRun) → DiffApplyResult
            └── finalizeTranscript → ValidationRunResult { outcome, textAfter, llmDiff, promptVersion, costs, pipelineStats }
    ↓
validationRun.outcome === "empty_text"? → safeFailRun(runId, "empty_text") → 422 empty_text
    ↓
getPipelineStats(voiceRun) + runCosts = { ...costs, ...validationRun.costs }
    ↓ persistValidationResult(runId, { textAfter, llmDiff, promptVersion, contentHash, pipelineStats, costs: runCosts })
    │   └── withDbRetry → UPDATE stage='saving', text_after, llm_diff, prompt_version, content_hash, pipeline_stats, costs
    ↓ finalizeAssistantRun({ assistantId, runId, textAfter })
    │   └── withDbRetry → DB transaction:
    │         ├── UPDATE status='DONE', stage='done', error=null (или SELECT createdAt если уже DONE)
    │         ├── assistantContextRepository.insertInContext (onConflictDoNothing)
    │         ├── assistantContextRepository.listWindowIds (limit=20)
    │         └── assistantContextRepository.archiveOutsideWindow
    ↓
acceptVoiceInput → { id, text, createdAt }
```

### Текстовый вход (`source: "text"`)

```text
POST /api/assistant/text-inputs (JSON: { text })
    ↓ acceptTextInput → validateTextInputOrThrow() — иначе 400 invalid_text
runAssistantRun({ source: "text", input: { text } })
    ↓ getMainAssistantOrThrow() → assistant
    ↓ createProcessingRunOrThrow(assistant.id, { source: "text", stage: "validation", textBefore: text })
    ↓ runVoiceRun({ source: "text", text })  [observers не передаётся, STT пропущен]
    ↓ [общий путь от hasLetters(rawText) → runValidationRun → persistValidationResult → finalizeAssistantRun]
    ↓
acceptTextInput → { id, text, createdAt }
```

### Сбой внутри `runVoiceRun` или записи

```text
Исключение / empty_text
    ├── VoiceRunError("stt_failed")         → safeFailRun(runId, "stt_failed")        → AppError(502, "stt_failed")
    ├── VoiceRunError("empty_transcript")   → safeFailRun(runId, "empty_transcript")  → AppError(422, "empty_transcript")
    ├── TranscriptPipelineError(code)       → safeFailRun(runId, code)                → AppError(500, code)
    ├── прочее (в т.ч. ConfigError/observer)→ safeFailRun(runId, "pipeline_failed")   → AppError(500, "pipeline_failed")
    ├── outcome === "empty_text"            → safeFailRun(runId, "empty_text")        → AppError(422, "empty_text")
    └── сбой persistValidation / finalize   → safeFailRun(runId, "save_failed")       → AppError(500, "save_failed")
```

## 6. Граничные случаи и обработка ошибок

|Ситуация|Поведение кода и состояние строки в БД|Результат для клиента|
|---|---|---|
|Все кандидаты STT упали|`observer` не вызывается; `FAILED`, `stage='stt'`, `error='stt_failed'`, `text_before=null`, `costs={}`, `pipeline_stats=null`|`502 stt_failed`|
|Часть кандидатов STT упала, последующий ответил|`sttErrorLabel` каждого сбоя копится в `speechToText.errors`; `costs.speechToText` получает `usage.costUsd` успешного кандидата; при `validationRun.outcome === "ok"` массив ошибок сохраняется в `pipeline_stats.speechToText`|`200` (или ошибка более позднего этапа)|
|STT вернул текст без букв|`onTranscript` отрабатывает **до** `hasLetters`: строка уже переведена в `stage='validation'`, `text_before` и `costs.speechToText` записаны; затем `FAILED`, `error='empty_transcript'`|`422 empty_transcript`|
|STT `usage` отсутствует или поля некорректны|`parseSttUsage` выставляет `null` для нечисловых/отрицательных значений; `durationSeconds` берёт fallback `durationMs / 1000` или `null`; `costs.speechToText` сохраняется как `number \| null`|прогон продолжается|
|Сбой `persistSpeechToTextResult` после 3 попыток БД|Исключение выходит из `runVoiceRun` в общий `catch`; `safeFailRun(runId, "pipeline_failed")`, `stage` остаётся `'stt'`|`500 pipeline_failed`|
|`V16` после Cleaner/Autofix (нет букв)|Prompt и LLM не вызываются; `outcome: "empty_text"`; `FAILED`, `stage='validation'`, `error='empty_text'`; `text_after`, `pipeline_stats` и `costs.validationRun` не записываются (ранние `text_before` и `costs.speechToText` сохраняются)|`422 empty_text`|
|LLM вернула правки, которые удалили все буквы|`runDiffApply` делает откат к `autofix.text` (прошедшему `V16`), `outcome: "reverted"`, `diff: null`; `llmErrorCode` становится `"llm_emptied_text"` и попадает в `pipeline_stats.validationRun`; поскольку в `autofix.text` есть буквы, `validationRun.outcome` остаётся `"ok"`, строка доходит до `DONE` и `costs.validationRun` сохраняется|`200` с текстом до LLM|
|Все LLM-модели в цепочке упали|`chatCompletionWithFallback` бросает последнюю ошибку; `runLlmRun` возвращает `errorCode: "llm_unavailable"` с уже накопленными правками и `usage`; `runDiffApply` возвращает безопасный текст (с принятыми правками или `autofix.text`); `DONE`, `"llm_unavailable"` в `pipeline_stats.validationRun`, `costs.validationRun = llmRun.usage.costUsd`|`200`|
|`ConfigError` в LLM (нет ключа/URL или пустая цепочка)|Не переключает модель и не превращается в `llm_unavailable`: `chatCompletionWithFallback` и `runLlmRun` пробрасывают исключение → `FAILED`, `stage='validation'`, `error='pipeline_failed'`|`500 pipeline_failed`|
|Нет промпта `voice_validation` в таблице `prompts`|`TranscriptPipelineError("prompt_not_configured")` → `FAILED`, `stage='validation'`, `error='prompt_not_configured'`; `text_before` и `costs.speechToText` уже сохранены|`500 prompt_not_configured`|
|Сбой `updateAfterValidation` после 3 попыток БД|`FAILED`, `stage='validation'`, `error='save_failed'`; в строке только ранние поля (`text_before`, `costs.speechToText` для голоса)|`500 save_failed`|
|Сбой финальной транзакции после 3 попыток БД|`FAILED`, `stage='saving'`, `error='save_failed'`; `text_after`, `llm_diff`, `content_hash`, `pipeline_stats` и полные `costs` остаются в строке|`500 save_failed`|
|Повтор финальной транзакции после уже закоммиченного `DONE`|`UPDATE` с guard `PROCESSING` возвращает пусто; `SELECT` находит `status === "DONE"` и переиспользует `createdAt`; `insertInContext` использует `onConflictDoNothing()`|`200` без дубля в контексте|
|Сбой `failRun` после 3 попыток БД|`safeFailRun` логирует ошибку и глотает её; строка остаётся в последнем записанном состоянии (`PROCESSING` с последним `stage`)|исходный HTTP-статус и код ошибки|

Восстановление зависших строк в статусе `PROCESSING` (если процесс завершился аварийно между записью прогресса и `failRun`) не реализовано: такие записи остаются в `PROCESSING` с последним сохранённым `stage`.
