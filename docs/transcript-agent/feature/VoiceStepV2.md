---

**Дата:** 23.12.2026
**Теги:** #features #voice-step #assistant-run #fallback #costs

---

# VoiceStep V2: прогресс прогона в БД, costs в `assistant_runs`, fallback LLM и STT

## 1. Зачем

До V2 путь «голос/текст → финальный транскрипт» записывался одной финальной транзакцией: до неё строка `assistant_runs` была `PROCESSING` без текста и стоимости, цены LLM лежали в отдельной `assistant_costs` и появлялись только у успешного прогона, а `failRun` перезаписывал `text_before` и обнулял `text_after`/`content_hash`. Внешние вызовы тоже были одиночными: `whisperStt` делал `withRetry` одного запроса к одному провайдеру, LLM вызывалась только моделью `deepseek-v4.1-flash`.

После V2 прогресс пишется инкрементально (`source`, `stage`, `text_before`, `text_after`, `costs`), `failRun` меняет только `status`/`error`, стоимость этапов хранится в `assistant_runs.costs` и сохраняется до финальной транзакции, записи в БД обёрнуты в `withDbRetry`, а STT и LLM перебирают цепочки моделей и провайдеров. HTTP-контракт и компактный ответ `{ id, text, createdAt }` не изменились.

## 2. Где/что уже было

- `runAssistantRun` — единственное место, где входной сценарий пишет в БД; `voice-run`, `validation-run`, `llm-run`, Cleaner, Autofix и DiffApply работают без БД и возвращают типизированные результаты.
- Пайплайн Cleaner → Autofix → LLM Run → DiffApply с repair-циклом и накоплением `usage`; prompt `voice_validation` читается из таблицы `prompts`.
- `assistant_runs`, `assistant_context` с уникальным частичным индексом `assistant_context_run_unique_idx` по `run_id`, окно `CONTEXT_WINDOW_LIMIT = 20` и репозиторий контекста (`insertInContext`, `listWindowIds`, `archiveOutsideWindow`); `withRetry`, `isRetryableError`, `AdapterError`, `ConfigError`, `AppError`, `TranscriptPipelineError`.
- Реестр `MODEL_PROVIDERS` / `MODEL_CATALOG` / `BASE_CASES` и `getPublicModelSettings()` для `/api/assistant/models`; `chatCompletion` (SSE, `usage`, внутренний `withRetry`), `getLlmConfig`, `whisperStt`, `getSttConfig`; входная валидация до создания run (`validateAudioMeta`, `validateTextInputOrThrow`).

## 3. Архитектура

```text
VoiceStep V2
├── assistant-run              — оркестратор и единственный persistence boundary
│   ├── index.ts               — сценарий, накопитель costs, обработка ошибок
│   └── model/{process-run,persist-run,config}.ts
├── entities/assistant-run     — SQL: createProcessing, updateAfterSpeechToText, updateAfterValidation, failRun
├── voice-input (без БД)       — voice-run (STT → observer → ValidationRun),
│                                validation-run (итог, costs.validationRun, stats.llm) и llm-run (repair, fallback-метаданные)
├── models/registry            — провайдеры, MODEL_CATALOG, BASE_CASES, STT_CHAIN
├── integrations/{llm,stt}     — chatCompletionWithFallback, claudeHubLlm, whisperStt
└── shared/lib                 — withDbRetry, isRetryableDbError, env-конфиги
```

|Модуль / функция|Ответственность|Взаимодействия|
|---|---|---|
|`runAssistantRun`|Ведёт прогон и владеет всеми записями прогресса|`createProcessingRunOrThrow`, `runVoiceRun`, `persist-*`, `finalizeAssistantRun`, `safeFailRun`|
|`process-run.ts`|Создание `PROCESSING`-run, best-effort `FAILED`|`withDbRetry`, `assistantRunsRepository`, `assistantsRepository`|
|`persist-run.ts`|Запись этапов и финальная транзакция|`assistantRunsRepository`, `assistantContextRepository`, `withDbRetry`|
|`runVoiceRun`|STT → observer → ValidationRun|`transcribeVoiceInput`, `observers.onTranscript`, `runValidationRun`|
|`runLlmRun`|Repair-цикл, usage по моделям, fallback-метаданные|`input.callModel` (`claudeHubLlm`)|
|`chatCompletionWithFallback`|Перебор цепочки LLM-моделей|`getLlmConfigForModel`, `chatCompletion`|
|`whisperStt.transcribeAudio`|Перебор `STT_CHAIN`, разбор `usage`|`getSttConfig`, `fetch`|

Этапы строки: `stt → validation → saving → done`; `FAILED` сохраняет последний `stage`: `stt` — упал STT, `validation` — ошибка до сохранения результата ValidationRun, `saving` — не удалась финальная транзакция.

## 4. Реализация

### 4.1 Схема БД и миграция

В `assistant_runs` добавлены `source` (`text`, nullable, `AssistantRunSource | null`), `stage` (`text`, nullable, `AssistantRunStage | null`; строка вместо pg-enum, чтобы добавлять этапы без миграции типа), `costs` (`jsonb NOT NULL DEFAULT '{}'::jsonb`). `updated_at` удалён, `assistant_costs` удалена; `updated_at` у `assistants` и `prompts` не тронут. Типы — в `entities/assistant-run/model/types.ts`, значения — в константах `ASSISTANT_RUN_SOURCE`/`ASSISTANT_RUN_STAGE` (`assistant-run/model/config.ts`).

Миграция `apps/api/drizzle/0001_voice_step_v2.sql`: добавление колонок; backfill `source` из `pipeline_stats->>'inputSource'` (`'voice'`/`'text'`) и `stage = 'done'` для `DONE`; блок `DO $$` с проверкой `to_regclass('public.assistant_costs')` переносит старые `costs` по `run_id` и делает `DROP TABLE assistant_costs`; затем `DROP COLUMN updated_at`. Накатывает владелец окружения, код миграцию не запускает.

### 4.2 Запись прогресса

```ts
// apps/api/src/features/assistant/assistant-run/index.ts
const costs: AssistantCostBreakdown = {};
const observers: VoiceRunObservers = {
  onTranscript: async (event) => {
    costs.speechToText = buildSpeechToTextCost(event.speechToText);
    await persistSpeechToTextResult(runId, {
      textBefore: event.transcript,
      costs: { ...costs },
    });
  },
};
```

`createProcessingRunOrThrow` вставляет `status = PROCESSING`, `source`, `stage`, `text_before`, `costs = {}`; для голоса это `stage = "stt"` и `textBefore = null`, для текста — `stage = "validation"` и текст входа. Любая ошибка после ретраев превращается в `AppError("service_unavailable", 503)`. Для текстового входа observer не передаётся (`toVoiceRunInput`), `updateAfterSpeechToText` не вызывается.

|Когда|Функция|Что пишется (guard: `id = runId AND status = 'PROCESSING'`)|
|---|---|---|
|Создание (voice / text)|`createProcessing`|`INSERT`: `status=PROCESSING`, `source`, `stage` (`stt`/`validation`), `text_before` (`null`/`<вход>`), `costs={}`|
|STT вернул текст|`updateAfterSpeechToText`|`stage=validation`, `text_before=<транскрипт>`, `costs` с `speechToText`|
|ValidationRun `ok`|`updateAfterValidation`|`stage=saving`, `text_after`, `llm_diff`, `prompt_version`, `content_hash`, `pipeline_stats`, `costs` (+`validationRun`)|
|Финал|`finalizeAssistantRun`|транзакция: `status=DONE`, `stage=done`, `error=null`; `assistant_context`; окно|
|Ошибка|`failRun`|только `status=FAILED`, `error=<код>`|

`updateAfterSpeechToText` и `updateAfterValidation` используют `.returning({ id })` и бросают `Error("run_not_processing")`, если строка не обновилась; `failRun` наличие строки не проверяет. В `updateAfterValidation` `promptVersion = validationRun.promptVersion ?? "1"`, `contentHash = hashTranscript(validationRun.textAfter)`, а `pipelineStats` — это `validationRun.stats` плюс `inputSource` и `stages: { speechToText: "completed" | "skipped", validationRun: "completed" }`. Статус на этом шаге остаётся `PROCESSING`, контекст не добавляется.

Финальная транзакция (`finalizeAssistantRun`):

```ts
// apps/api/src/features/assistant/assistant-run/model/persist-run.ts
return withDbRetry(() => getDb().transaction(async (tx) => {
  const [updated] = await tx.update(assistantRuns)
    .set({ status: "DONE", stage: ASSISTANT_RUN_STAGE.done, error: null })
    .where(and(eq(assistantRuns.id, input.runId), eq(assistantRuns.status, "PROCESSING")))
    .returning({ createdAt: assistantRuns.createdAt });

  let createdAt = updated?.createdAt;
  if (!createdAt) {
    const [existing] = await tx
      .select({ createdAt: assistantRuns.createdAt, status: assistantRuns.status })
      .from(assistantRuns).where(eq(assistantRuns.id, input.runId)).limit(1);
    if (!existing || existing.status !== "DONE") throw new Error("run_not_processing");
    createdAt = existing.createdAt;
  }
  /* insertInContext (onConflictDoNothing), listWindowIds, archiveOutsideWindow */
  return { createdAt };
}));
```

Ветка `if (!createdAt)` делает повтор транзакции безопасным: если предыдущая попытка уже закоммитила `DONE`, но ответ потерялся, `UPDATE` не находит строку в `PROCESSING`, строка читается повторно и возвращается её `createdAt`. `insertInContext` использует `onConflictDoNothing()` и опирается на уникальный частичный индекс по `run_id`, поэтому контекст не дублируется; окно из 20 записей пересчитывается, лишние архивируются. `safeFailRun` оборачивает `failRun` в `withDbRetry`, глотает ошибку записи и логирует её, чтобы клиент получил исходный код ошибки сценария.

### 4.3 Наблюдатель STT в VoiceRun

`VoiceRunInput` для голоса принимает `observers?: VoiceRunObservers` с `onTranscript?(event)`, где `event = { transcript; speechToText: CompletedSpeechToTextStep }`. `runVoiceRun` вызывает его сразу после успешного STT и до проверки `hasLetters`:

```ts
// apps/api/src/features/assistant/voice-input/voice-run/index.ts
// Runs before the hasLetters check so empty transcripts still persist text_before and STT cost.
await input.observers?.onTranscript?.({ transcript: rawText, speechToText: completed });
```

Поэтому транскрипт без букв (`empty_transcript`) уже оставляет `text_before` и `costs.speechToText` в БД, а ошибка observer пробрасывается как обычное исключение прогона. `CompletedSpeechToTextStep` содержит `transcript`, `modelId`, `providerId` (`openrouter`), `routingProvider`, `usage`, `requests`, `attemptedProviders`. Наблюдатель необязателен: бенчмарк и вызовы `runVoiceRun` без БД работают без изменений.

### 4.4 Ретраи записей в БД

```ts
// apps/api/src/shared/lib/retry.ts
export async function withDbRetry<T>(operation: () => Promise<T>): Promise<T> {
  return withRetry(operation, { attempts: 3, delayMs: 1000, shouldRetry: isRetryableDbError });
}
```

`isRetryableDbError` проверяет `error.code` и `error.cause.code`: класс PostgreSQL `08`, коды `57P01`–`57P03`, `53300` и сетевые коды Node (`ECONNRESET`, `ETIMEDOUT`, `ENOTFOUND`, `EAI_AGAIN`, `ECONNREFUSED`, `EPIPE`, `UND_ERR_*`, `ABORT_ERR`); для остальных ошибок действует общий `isRetryableError` (ретраибельный `AdapterError`, HTTP 408/429/5xx, `fetch failed`, таймауты). Нарушения ограничений и прикладные ошибки вроде `run_not_processing` не ретраятся; перед повтором `withRetry` пишет `console.warn("[retry] attempt ...")`.

Через `withDbRetry` проходят все записи жизненного цикла: `createProcessing`, `updateAfterSpeechToText`, `updateAfterValidation`, транзакция `finalizeAssistantRun`, `failRun`. Чтение ассистента и история не оборачиваются; STT и LLM повторно не вызываются.

### 4.5 LLM: цепочка моделей и usage по моделям

В `MODEL_CATALOG` (все `providerId: "claudehub"`) ключ `deepseek-v4.1-flash` заменён на `deepseek-v4.1-flash-1017`, добавлены `Qwen-3.8-Max` и `kimi-k3.1-pro`; порядок fallback задан одним местом: `BASE_CASES.transcriptStep.models = [deepseek-v4.1-flash-1017, Qwen-3.8-Max, kimi-k3.1-pro]`. `chatCompletion` остаётся вызовом одной модели с `withRetry` (3 попытки, пауза 1 с). `getLlmConfigForModel(model)` собирает `LlmConfig` под `ModelDefinition` (URL и ключ по `providerId` из `MODEL_PROVIDERS`, модель — `model.id`, остальное из env); прежний `getLlmConfig()` строит конфиг для `models[0]`. Отсутствие ключа или URL даёт `ConfigError`.

Цепочку реализует `chatCompletionWithFallback`, на который теперь указывает `claudeHubLlm`:

```ts
// apps/api/src/integrations/llm/openai-compatible-llm.ts
for (let index = 0; index < models.length; index++) {
  const model = models[index];
  attemptedModels.push(model.id);
  try {
    const config = getLlmConfigForModel(model);
    const result = await complete(input.messages, config);
    return { ...result, model: result.model ?? model.id, attemptedModels: [...attemptedModels], fallbackUsed: index > 0 };
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    lastError = error;
  }
}
```

Каждая модель внутри `complete` получает свои 3 транспортные попытки. `ConfigError` (и пустая цепочка) не переключает модель и прерывает цепочку; другая ошибка ведёт к следующей модели, после исчерпания выбрасывается последняя ошибка. `runLlmRun` обращается к цепочке на каждое обращение repair-цикла, каждый раз начиная с primary; логические ошибки ответа (JSON, схема, guard, частичное применение) модель не переключают и уходят в repair.

- `ConfigError` из `callModel` пробрасывается, а не превращается в `llm_unavailable`; другая ошибка `callModel` даёт `llm_unavailable` с накопленными правками и usage.
- `attemptedModels` — объединение `response.attemptedModels` и `response.model` по всем попыткам; `fallbackUsed = true`, если его выставил ответ или в `attemptedModels` больше одной модели.
- `usageByModel: Record<modelId, LlmUsageTotals>` — вклад каждого ответа (ключ `response.model ?? lastModel ?? "unknown"`); `usage` остаётся суммарным, `requests` считает ответы.
- `runValidationRun` берёт `respondedModel = findModelById(llmRun.model) ?? BASE_CASES.transcriptStep.models[0]`, `providerId` — у неё, `modelId = llmRun.model ?? respondedModel.id`, `usageByModel` попадает в cost только при непустом объекте; `pipeline_stats.llm` (`buildStats`) дополняется `attemptedModels`, `fallbackUsed`, `usageByModel`.

### 4.6 STT: цепочка кандидатов и разбор usage

```ts
// apps/api/src/features/assistant/models/registry.ts
export const STT_CHAIN: readonly SttRoutingCandidate[] = [
  { model: MODEL_CATALOG["openai/whisper-large-v3"], provider: "deepinfra", attempts: 1 },
  { model: MODEL_CATALOG["openai/whisper-large-v3"], provider: "together", attempts: 1 },
  { model: MODEL_CATALOG["openai/whisper-large-v3-turbo"], provider: "deepinfra", attempts: 1 },
];
```

В каталоге появилась `openai/whisper-large-v3-turbo`, routing-провайдеры описаны в `STT_ROUTING_PROVIDERS` (`deepinfra`, `together`). `whisperStt.transcribeAudio` последовательно проходит `STT_CHAIN`, делая на кандидата `attempts` запросов (сейчас по одному): прежний `withRetry` вокруг одного и того же запроса убран, неудачный провайдер сразу сменяется следующим.

Запрос — JSON на `{baseUrl}/audio/transcriptions`: `model`, `input_audio: { data: base64, format }`, `language` (если задан `STT_LANGUAGE`), `response_format: "json"`, `provider: { only: [slug], allow_fallbacks: false }` (собирает `buildSttProviderPreference`); формат по базовому MIME (`webm`, `ogg`, `m4a`, `mp3`, `wav`, иначе `webm`), таймаут `STT_TIMEOUT_MS` (по умолчанию 60 000 мс). Любая неудача кандидата — не-2xx (`stt_http_error`), пустое тело, пустой или отсутствующий `text` (`empty_stt_response`), таймаут (`stt_timeout`) — переводит цикл к следующему; `requests` считает реальные запросы, `attemptedProviders` хранит уникальный список провайдеров. Когда кандидаты исчерпаны, выбрасывается последняя ошибка, и `runVoiceRun` превращает её в `VoiceRunError("stt_failed")`.

`parseTranscriptBody` принимает JSON `{ text, usage }`, а для провайдеров с обычным текстом считает телом весь transcript без usage. `parseSttUsage` устойчив к именам полей: стоимость — `cost`/`cost_usd`/`total_cost`, токены — `prompt_tokens`/`input_tokens` и `completion_tokens`/`output_tokens`, `reasoning_tokens` или `completion_tokens_details.reasoning_tokens`, секунды — `seconds`/`duration`/`duration_seconds`/`audio_seconds` с запасным `durationMs / 1000`; нечисловые и отрицательные значения дают `null` и не роняют прогон. `getSttConfig()` теперь отдаёт только параметры OpenRouter (`baseUrl`, `OPENROUTER_API_KEY`, `language`, `timeoutMs`), модель и провайдер приходят из реестра. `SttAdapter.transcribeAudio` возвращает `SttTranscriptionResult` (`text`, `modelId`, `providerId`, `routingProvider`, `usage`, `requests`, `attemptedProviders`), `transcribeVoiceInput` прокидывает `durationMs`. `getPublicModelSettings()` сохраняет форму: новые модели видны в `models`, цепочка LLM — в `cases[transcriptStep].models`, `transcriptionModel` — `openai/whisper-large-v3`.

### 4.7 Costs: формат и накопление

```ts
// apps/api/src/features/assistant/models/types.ts
export type AssistantStageCost = {
  providerId: ModelProviderId; modelId: string; requests: number;
  costUsd: number | null; promptTokens: number | null;
  completionTokens: number | null; reasoningTokens: number | null;
  routingProvider?: SttRoutingProviderId | null;
  durationSeconds?: number | null;
  usageByModel?: Record<string, LlmUsageTotals>;
};
export type AssistantCostBreakdown = Record<string, AssistantStageCost>;
```

Ключи этапов — `speechToText` и `validationRun`. `speechToText` собирает `buildSpeechToTextCost`: `providerId: "openrouter"`, фактическая `modelId`, `routingProvider`, `durationSeconds`, `requests`, usage ответа. `validationRun` собирает `runValidationRun`: `providerId: "claudehub"`, `modelId` ответившей модели, суммарный usage, `requests` и (если моделей было несколько) `usageByModel`.

Накопитель — локальный объект `costs` в `runAssistantRun`; каждая запись отправляет **весь** накопленный объект целиком, без merge на стороне SQL: observer пишет `{ speechToText }`, сохранение ValidationRun — `{ ...costs, ...validationRun.costs }`. Стоимость LLM попадает в БД тем же `UPDATE`, что и `text_after`/`pipeline_stats`, то есть до финальной транзакции, и остаётся при её падении. Фиксируются только успешные ответы провайдеров; неуспешные попытки без usage в costs не попадают, их следы — в `pipeline_stats.llm`.

## 5. Потоки данных

Успешный голосовой прогон:

```text
POST /api/voice/transcriptions → validateAudioMeta → acceptVoiceInput → runAssistantRun({ source: "voice" })
    ↓ getMainAssistantOrThrow() → assistant
    ↓ createProcessingRunOrThrow() → INSERT assistant_runs(PROCESSING, source=voice, stage=stt, text_before=null, costs={}) → runId
runVoiceRun({ audio, mimeType, durationMs, observers })
    ├── transcribeVoiceInput() → whisperStt.transcribeAudio()
    │       ├── whisper-large-v3 @ deepinfra → ошибка
    │       ├── whisper-large-v3 @ together → ok → SttTranscriptionResult{ text, routingProvider, usage, requests: 2, ... }
    │       └── иначе whisper-large-v3-turbo @ deepinfra → иначе VoiceRunError("stt_failed")
    ├── observers.onTranscript({ transcript, speechToText }) → costs.speechToText → persistSpeechToTextResult()
    ├── hasLetters(rawText) — иначе VoiceRunError("empty_transcript")
    └── runValidationRun(rawText)
            ├── runCleanup → runAutofix → V16? → outcome "empty_text"
            ├── prompts.getByName("voice_validation") → иначе TranscriptPipelineError("prompt_not_configured")
            ├── runLlmRun → claudeHubLlm → chatCompletionWithFallback (на каждое обращение repair-цикла)
            └── runDiffApply → ValidationRunResult{ outcome, textAfter, llmDiff, promptVersion, costs, stats }
    ↓ persistValidationResult() → UPDATE stage=saving (+ text_after, llm_diff, pipeline_stats, costs)
    ↓ finalizeAssistantRun() → транзакция: UPDATE status=DONE, stage=done; INSERT assistant_context; архивация окна
acceptVoiceInput → { id, text, createdAt }
```

Текстовый вход (`POST /api/assistant/text-inputs`) проходит тот же путь без STT и observer: `validateTextInputOrThrow` до создания run, `INSERT` сразу со `stage = "validation"` и `text_before = <текст>`, далее `runValidationRun` → `persistValidationResult` → `finalizeAssistantRun`. Сбой на любом шаге ведёт в `safeFailRun(runId, <код>) → failRun`: `stt_failed`, `empty_transcript`, `empty_text`, код `TranscriptPipelineError`, `pipeline_failed` для прочих исключений и `save_failed` для сбоев `persistValidationResult`/`finalizeAssistantRun`.

## 6. Граничные случаи и обработка ошибок

|Ситуация|Поведение и состояние строки|Клиент|
|---|---|---|
|Все кандидаты STT упали|observer не вызывается; `FAILED`, `stage=stt`, `text_before=null`, `costs={}`|`502 stt_failed`|
|STT вернул текст без букв|observer уже записал `text_before` и `costs.speechToText`; затем `FAILED`, `stage=validation`, поля сохранены|`422 empty_transcript`|
|Запись после STT (observer) не удалась после 3 попыток|исключение выходит из `runVoiceRun` в общий catch → `FAILED`, `error=pipeline_failed` (если `FAILED` удалось записать)|`500 pipeline_failed`|
|`V16` после Cleaner/Autofix или `textAfter` после DiffApply без букв|`outcome: "empty_text"`; `FAILED`, `stage=validation`; `text_after`, `pipeline_stats` и `costs.validationRun` не пишутся (во втором случае стоимость LLM теряется, в stats LLM — `llm_emptied_text`)|`422 empty_text`|
|В `prompts` нет `voice_validation`|`TranscriptPipelineError("prompt_not_configured")` → `FAILED`; `text_before` и STT-cost уже записаны|`500 prompt_not_configured`|
|`ConfigError` из LLM-конфига|не переключает модель и не становится `llm_unavailable`: `runLlmRun` пробрасывает → `FAILED`, `error=pipeline_failed`|`500 pipeline_failed`|
|Не удался `updateAfterValidation` после ретраев|`FAILED`, `error=save_failed`, `stage=validation`; в строке только ранние поля|`500 save_failed`|
|Не удалась финальная транзакция после ретраев|`FAILED`, `error=save_failed`, `stage=saving`; `text_after`, `pipeline_stats`, `costs` остаются в строке|`500 save_failed`|
|Повтор финальной транзакции после закоммиченного `DONE`|`UPDATE` не меняет строку, select находит `DONE` → возвращается `createdAt`; `onConflictDoNothing` не дублирует контекст|успех|
|`failRun` не смог записать `FAILED`|ошибка глотается и логируется, строка остаётся в последнем записанном состоянии|исходный код ошибки|
|STT `usage` отсутствует или некорректен|`costUsd`/токены `null`, `durationSeconds` из `durationMs` или `null`; `costs.speechToText` пишется с моделью, `routingProvider` и `requests`|прогон продолжается|
|Все LLM-модели исчерпаны|`llm_unavailable`; ValidationRun отдаёт безопасный текст после Autofix; `DONE`, ошибка в `pipeline_stats.llm`, `costs.validationRun` с `null`-usage и последней/primary моделью|`200`|

Зависшие `PROCESSING` не восстанавливаются: если процесс завершился между записью прогресса и `failRun`, строка остаётся в `PROCESSING` с последним `stage`.
