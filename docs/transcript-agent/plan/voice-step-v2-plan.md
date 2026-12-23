# VoiceStep V2 — план реализации: прогресс прогона в БД, costs в `assistant_runs`, fallback LLM и STT

Статус: **план для отдельного исполнителя, не реализовано**.
Этот документ фиксирует утверждённые решения по инкрементальной записи прогресса AssistantRun, переносу costs в `assistant_runs`, ретраям записей в БД и fallback-цепочкам моделей и провайдеров. Код по этому плану ещё не писался.

Ориентиры в репозитории:
- Текущая реализация и контракты: [`../feature/VoiceStep.md`](../feature/VoiceStep.md).
- Исходная спецификация среза 1 (историческая): [`transcript-step-plan.md`](transcript-step-plan.md).

---

## 0. Что должно получиться

Кратко, что утверждено и должно быть реализовано:

- В `assistant_runs` добавляются поля `source`, `stage`, `costs`; поле `updated_at` удаляется; таблица `assistant_costs` удаляется, её данные переносятся в `assistant_runs.costs`.
- `costs` хранятся в `assistant_runs` как JSON по этапам: STT (Whisper), ValidationRun (LLM-валидатор) и будущие этапы. Запись идёт по мере прохождения этапов; история цен не чистится.
- Прогресс прогона пишется инкрементально: создание run → после Whisper → после ValidationRun → отдельная финальная транзакция (`DONE` + контекст). Cleaner и Autofix промежуточные тексты не пишут и `stage` не меняют.
- `failRun` меняет только `status = FAILED` и `error`, не затирая уже сохранённые поля и `stage`.
- Каждая запись в БД оборачивается в ретрай (3 попытки, пауза 1 с); ошибки после исчерпания попыток не проглатываются.
- Зависшие `PROCESSING` не восстанавливаются; live-прогресс в API/UI сейчас не делается.
- LLM fallback: `deepseek-v4.1-flash-1017` → `Qwen-3.8-Max` → `kimi-k3.1-pro`, по 3 транспортные попытки на модель; все упали — `llm_unavailable` (деградация как сейчас).
- STT fallback и провайдеры: `openai/whisper-large-v3` @ DeepInfra → `openai/whisper-large-v3` @ Together → `openai/whisper-large-v3-turbo` @ DeepInfra, по 1 запросу на кандидата; все упали — `stt_failed`.
- Модели, провайдеры и цепочки описаны в registry (`features/assistant/models/registry.ts`) — единая точка изменения.
- Миграции в БД применяет владелец окружения. Исполнитель меняет Drizzle-схему и готовит SQL-миграцию в `apps/api/drizzle/`, но **не запускает** `db:migrate` против реальной БД.

---

## 1. Контекст проекта: что изучить перед работой

Ниже только относящиеся к задаче файлы и то, что в них важно.

### 1.1 Оркестратор и персистентность AssistantRun

- `apps/api/src/features/assistant/assistant-run/index.ts` — `runAssistantRun`: находит `main`-ассистента, создаёт `PROCESSING`-run, вызывает `runVoiceRun`, при успехе вызывает `persistAssistantRun`, при ошибках — `safeFailRun`. Это единственное место записи run в текущем сценарии; здесь будут новые точки записи. HTTP-обёртки возвращают компактный ответ `{ id, text, createdAt }` — его менять нельзя.
- `apps/api/src/features/assistant/assistant-run/model/process-run.ts` — `getMainAssistantOrThrow`, `createProcessingRunOrThrow`, `safeFailRun` (best-effort, глотает ошибку записи). Нужно расширить создание run и пересмотреть ретраи/обработку ошибок `failRun`.
- `apps/api/src/features/assistant/assistant-run/model/persist-run.ts` — сейчас одна финальная транзакция: `UPDATE` run в `DONE` (с `updatedAt`), `INSERT assistant_costs`, `INSERT assistant_context`, архивация окна. Будет разбита на отдельные операции по этапам; вставка `assistant_costs` уходит.
- `apps/api/src/features/assistant/assistant-run/model/types.ts` — `PersistAssistantRunInput`, `AssistantRunResult`; здесь же появятся типы входов новых операций записи (сами `AssistantRunSource`/`AssistantRunStage` — в типах сущности `assistant-run`).
- `apps/api/src/features/assistant/assistant-run/model/config.ts` — сейчас только `ASSISTANT_KEY`. Удобное место для констант стадий.

### 1.2 Сущность `assistant_run` и схема БД

- `apps/api/src/entities/assistant-run/model/types.ts` — `AssistantRun`, `RunStatus`, `DoneRunSummary`. Сейчас содержит `updatedAt`; нужно привести к новой схеме (`source`, `stage`, `costs`, без `updatedAt`).
- `apps/api/src/entities/assistant-run/api/assistant-runs.repository.ts` — `createProcessing`, `failRun` (сейчас обнуляет `textBefore/textAfter/contentHash/pipelineStats` и пишет `updatedAt`), `listDone`, `getDoneById`. Последние два используются API истории — их контракт не ломать.
- `apps/api/src/shared/db/schema/assistant.ts` — таблицы `assistants`, `assistant_runs`, `assistant_context`, `assistant_costs`; enum `assistant_run_status`, `assistant_context_status`. Здесь добавляются `source`, `stage`, `costs`, удаляются `updated_at` у `assistant_runs` и таблица `assistant_costs`. `updated_at` у `assistants` и `prompts` не трогать.
- `apps/api/src/entities/assistant-context/api/assistant-context.repository.ts`, `apps/api/src/entities/assistant-context/model/window.ts` — `insertInContext`, `listWindowIds`, `archiveOutsideWindow`, лимит окна 20. Переиспользуются в финальной транзакции без изменения логики. В схеме есть уникальный частичный индекс по `run_id` — учесть для идемпотентности финального шага.
- `apps/api/drizzle.config.ts`, `apps/api/drizzle/0000_spooky_venus.sql`, `apps/api/drizzle/meta/_journal.json` — как устроены миграции drizzle-kit; скрипты `db:generate`/`db:migrate` в `apps/api/package.json`.

### 1.3 Голосовой путь и ValidationRun

- `apps/api/src/features/assistant/voice-input/voice-run/index.ts`, `voice-run/types.ts` — `runVoiceRun`: вызывает STT (`transcribeVoiceInput`), затем проверяет `hasLetters(rawText)` (важно: hook записи `text_before` должен сработать **до** этой проверки, чтобы пустой транскрипт тоже сохранился), затем вызывает `runValidationRun`. Ошибки: `VoiceRunError("stt_failed")`, `VoiceRunError("empty_transcript", rawText)`. Сейчас возвращает `steps.speechToText = { status, transcript }` без модели/провайдера/usage.
- `apps/api/src/features/assistant/voice-input/model/types.ts` — `SttAdapter` сейчас возвращает `Promise<string>`, `VoiceInputRequest` (есть `durationMs`, но он не доходит до `VoiceRunInput`/адаптера). Здесь меняется контракт STT-результата.
- `apps/api/src/features/assistant/voice-input/model/accept-voice-input.ts` — выбор адаптера `whisperStt` по умолчанию.
- `apps/api/src/features/assistant/voice-input/validation-run/index.ts` — строгий порядок Cleaner → Autofix → проверка V16 → загрузка prompt `voice_validation` → `runLlmRun` → `runDiffApply`. Здесь собирается `costs` с ключом `validationRun` (сейчас с захардкоженными `providerId: "claudehub"` и дефолтной моделью `MODEL_CATALOG["deepseek-v4.1-flash"]`) и `outcome: "empty_text"` при V16 или пустом итоге. `prompt_not_configured` выбрасывается исключением.
- `apps/api/src/features/assistant/voice-input/validation-run/types.ts`, `diff-apply.ts` — `ValidationRunDeps`, `ValidationRunResult`, `DiffApplyResult`. Пайплайн не имеет доступа к БД и таким должен остаться.
- `apps/api/src/features/assistant/voice-input/llm-run/index.ts`, `config/index.ts`, `types/index.ts` — repair-цикл до 3 попыток, накопление `usage` по ответам, `model = lastModel`, при выброшенном исключении `callModel` сразу возвращает `llm_unavailable` (с сохранением уже принятых правок/usage). `LlmModelResponse` содержит `rawContent`, `model`, `reasoning`, `usage`.

### 1.4 Модели, провайдеры и адаптеры

- `apps/api/src/features/assistant/models/registry.ts` — `MODEL_PROVIDERS` (сейчас `openrouter` для STT и `claudehub` для LLM), `MODEL_CATALOG` (сейчас только `openai/whisper-large-v3` и `deepseek-v4.1-flash`), `BASE_CASES.transcriptStep.models`, `getPublicModelSettings()`, `resolveProviderBaseUrl()`.
- `apps/api/src/features/assistant/models/types.ts` — `LlmUsage`, `LlmUsageTotals`, `AssistantStageCost`, `AssistantCostBreakdown = Record<string, AssistantStageCost>`.
- `apps/api/src/integrations/llm/openai-compatible-llm.ts` — `chatCompletion` (SSE-запрос одной модели, обёрнут в `withRetry`, парсит `usage.cost/tokens`), `claudeHubLlm: LlmCallModel` (сейчас просто вызывает `chatCompletion` с конфигом по умолчанию).
- `apps/api/src/integrations/llm/config.ts` + `apps/api/src/shared/lib/env.ts` — `getLlmConfig()` берёт модель из `BASE_CASES.transcriptStep.models[0].id`, а ключи/URL/тайминги из env; `getSttConfig()` берёт единственную модель `openai/whisper-large-v3` из каталога. `ConfigError` — при отсутствии env.
- `apps/api/src/integrations/stt/whisper-stt.ts` — multipart-запрос на `/audio/transcriptions` с полем `model`; сейчас обёрнут в `withRetry` (3 попытки одного и того же запроса); из ответа читается только `text` (usage/стоимость теряются); возвращает строку.
- `apps/api/src/shared/lib/retry.ts` — `withRetry`, `isRetryableError` (понимает `AdapterError`, HTTP-статусы 408/429/5xx, сетевые коды, таймауты; `ConfigError` не ретраит).
- `apps/api/src/shared/lib/errors.ts` — `AppError`, `ConfigError`, `TranscriptPipelineError`, `AdapterError`.

### 1.5 Потребители и тесты, которые затронет изменение

- `apps/api/src/app/routes/voice.routes.ts`, `text.routes.ts` — HTTP-контракт не меняется; `durationMs` приходит в multipart (может пригодиться для оценки секунд STT).
- `apps/api/src/app/routes/runs.routes.ts`, `models.routes.ts`, `apps/api/src/features/assistant/voice-input/model/transcript-history.ts` — история и настройки моделей; форматы ответов сохраняем.
- `apps/web/src/features/assistant-models/lib/api.ts`, `apps/web/src/views/settings/ui/model-settings-section.tsx`, `apps/web/src/app/api/assistant/models/route.ts` — потребители `getPublicModelSettings()`; тип `AssistantModelSettings` ожидает поля `providers`, `models`, `cases`, `transcriptionModel`. Новые модели/цепочки должны появляться в этой же форме (при необходимости — только аддитивные поля).
- `Data/voice-step/run-benchmark.ts` — ссылается на `MODEL_CATALOG["deepseek-v4.1-flash"]` и использует `claudeHubLlm`/`runLlmRun`; после переименования модели и включения fallback должен продолжать работать.
- Тесты в `apps/api/tests/`: `claudehub-llm.test.ts` (старый ключ модели, форма `LlmConfig`, mock SSE), `voice-run.test.ts` (фейковый `stt.transcribeAudio` возвращает строку), `finalization.test.ts` (LLM/validation, стоимость и ошибки), `retry-window.test.ts` (`withRetry`, окно контекста), `diff-llm.test.ts` (логика LLM run/guard). Их нужно обновить под новые контракты.
- `apps/api/package.json` — скрипты `typecheck`, `test`, `db:generate`.

---

## 2. Схема БД и миграция

### 2.1 Новые и удаляемые поля `assistant_runs`

| Поле | Тип | Правила |
|---|---|---|
| `source` | `text`, nullable в БД | `"voice" \| "text"`. Новые строки заполняют всегда. Старые строки можно best-effort заполнить из `pipeline_stats->>'inputSource'`; если там пусто — остаётся `null`. Тип `AssistantRunSource` в `entities/assistant-run/model/types.ts`. |
| `stage` | `text`, nullable в БД | Текущий этап: `"stt" \| "validation" \| "saving" \| "done"`. Используется `text`, а не pg enum, чтобы добавлять этапы без миграции типа; допустимые значения проверяются на уровне TS. Константы значений — в `assistant-run/model/config.ts`. |
| `costs` | `jsonb` | Тип `AssistantCostBreakdown` из `features/assistant/models/types.ts`. `NOT NULL DEFAULT '{}'::jsonb`; существующие строки заполняются из `assistant_costs.costs` в миграции. |
| `updated_at` | — | Удаляется из `assistant_runs`: из схемы, из типа `AssistantRun`, из всех `.set(...)`, из репозиториев. `updated_at` у `assistants`/`prompts` остаётся. |

Таблица `assistant_costs` удаляется: сначала в миграции переносим её `costs` в `assistant_runs.costs` по `run_id` (чтобы не потерять историю цен), затем `DROP TABLE`. Из `schema/assistant.ts` убираем определение `assistantCosts` и экспорт `AssistantCostRow`; импорт типа `AssistantCostBreakdown` остаётся для `assistant_runs.costs`.

### 2.2 Миграция

- Обновить `apps/api/src/shared/db/schema/assistant.ts`.
- Выполнить `pnpm --filter @ai-assistant/api db:generate`, получить новую SQL-миграцию в `apps/api/drizzle/` (и обновление `meta/_journal.json`).
- Проверить сгенерированный SQL и при необходимости дописать в миграцию backfill: `source` из `pipeline_stats->>'inputSource'`, `costs` из `assistant_costs`, `stage = 'done'` для существующих `DONE` (опционально). Убедиться, что backfill выполняется **до** `DROP TABLE assistant_costs`.
- **Не запускать** `db:migrate`. Миграцию в БД добавляет владелец окружения; исполнитель только коммитит схему и файл миграции.

---

## 3. Жизненный цикл AssistantRun: когда и что пишется

Правило границ: единственное место, где входной сценарий пишет в БД, — `features/assistant/assistant-run`. `voice-run`, `validation-run`, `llm-run`, `cleaner`, `autofix`, `diff-apply` остаются без доступа к БД и возвращают типизированные результаты. Репозитории в `entities/assistant-run` выполняют только SQL.

### 3.1 Создание run

- **Голос** (`source: "voice"`): `INSERT assistant_runs` со значениями: `assistantId`, `status = PROCESSING`, `source = "voice"`, `stage = "stt"`, `text_before = null`, `costs = {}`. `text_before` для голоса на инициализации не заполняется — он появится после Whisper.
- **Готовый текст** (`source: "text"`): текст уже провалидирован в `acceptTextInput` (`validateTextInputOrThrow`) до вызова `runAssistantRun`. `INSERT`: `status = PROCESSING`, `source = "text"`, `stage = "validation"`, `text_before = <этот текст>`, `costs = {}`.
- Запись обёрнута в DB-ретрай (раздел 3.9). Если после ретраев не удалось — как сейчас `503 service_unavailable`, run не создан.

### 3.2 Голос: Whisper → `text_before`, stage и STT-cost

- Сразу после того, как `transcribeVoiceInput` вернул результат и **до** проверки `hasLetters` в `runVoiceRun`, вызывается опциональный observer/hook, переданный из `assistant-run`. В hook передаются: транскрипт, фактические модель и routing-провайдер STT, usage/стоимость (если провайдер их вернул).
- `assistant-run` в ответ на hook делает retry-обновление той же строки: `stage = "validation"`, `text_before = <транскрипт>`, в `costs` добавляет этап `speechToText` (если usage/стоимость есть; при отсутствии usage фиксируются хотя бы модель/провайдер/запросы с `costUsd = null` — см. раздел 4).
- Это гарантирует: даже если транскрипт без букв (`empty_transcript`), `text_before` и STT-cost уже лежат в БД, а `failRun` только проставит `FAILED` и ошибку.
- Если STT упал (ни один кандидат не ответил, транскрипта нет) — hook не вызывается; в БД остаётся созданная строка со `stage = "stt"`, затем `failRun("stt_failed")`.
- Для текстового входа hook не нужен: `text_before` и `stage = "validation"` записаны при создании.
- Контракт hook описать в `voice-run/types.ts` (например, необязательное поле входа `observers`/`onTranscript`). Он должен быть необязательным, чтобы бенчмарк и существующие вызовы `runVoiceRun` без БД продолжали работать. Ошибка hook (после ретраев) пробрасывается — прогон падает, как и любая ошибка записи прогресса.

### 3.3 Cleaner и Autofix

- Никаких записей в БД и смены `stage`. Всё время, пока идут Cleaner → Autofix → LLM → DiffApply, в строке виден `stage = "validation"`. Промежуточные тексты после Cleaner/Autofix не сохраняются (они остаются только внутри итогового `pipeline_stats`, как и сейчас).

### 3.4 ValidationRun завершился успешно (`outcome: "ok"`)

Один retry-запрос `UPDATE assistant_runs` (где `id = runId` и `status = PROCESSING`) со значениями:

- `stage = "saving"`;
- `text_after = validationRun.textAfter` (итоговый текст после DiffApply, существующая колонка);
- `llm_diff = validationRun.llmDiff`;
- `prompt_version = validationRun.promptVersion ?? "1"`;
- `content_hash = hashTranscript(validationRun.textAfter)`;
- `pipeline_stats = <как сейчас: stats + inputSource + stages>`;
- `costs = <накопленный за прогон объект: speechToText + validationRun>`.

Статус на этом шаге остаётся `PROCESSING`, контекст ещё не добавляется. Если `UPDATE` не затронул ни одной строки — это ошибка выполнения.

### 3.5 Ошибки ValidationRun и пустой текст

- `validationRun.outcome === "empty_text"` (V16 до LLM или пустой итог): `failRun` с `error = "empty_text"`, HTTP `422`. Дополнительные поля (`text_after`, `pipeline_stats`, `costs` LLM) не пишутся: к этому моменту уже сохранены `text_before` (после STT или при создании) и, для голоса, `costs.speechToText`.
- `TranscriptPipelineError("prompt_not_configured")`: `failRun("prompt_not_configured")`, HTTP `500`. `text_before` и STT-cost уже сохранены.
- Любое неожиданное исключение в пайплайне: `failRun("pipeline_failed")`, HTTP `500`.
- `VoiceRunError("stt_failed")`: `failRun("stt_failed")`, HTTP `502`; `text_before` остаётся `null`.
- `VoiceRunError("empty_transcript")`: транскрипт уже записан hook-ом в `text_before`; `failRun("empty_transcript")`, HTTP `422`. Передавать `textBefore` в `failRun` больше не нужно.

### 3.6 Финальный шаг

Отдельная транзакция (через DB-ретрай):

1. `UPDATE assistant_runs` (guard: `id = runId` и `status = PROCESSING`): `status = "DONE"`, `stage = "done"`, `error = null`. Остальные поля не трогаем — они уже записаны на шаге 3.4.
2. Вставить `assistant_context` (`IN_CONTEXT`, `runId`, `assistantId`, текст = `textAfter`). Шаг должен быть идемпотентным: уникальный индекс по `run_id` не даёт дублей (например, upsert/`onConflictDoNothing` + проверка существования).
3. `listWindowIds` (лимит 20) и `archiveOutsideWindow` — как сейчас.
4. Вернуть `createdAt` для компактного HTTP-ответа.

Если финальная транзакция не удалась после всех ретраев — вызываем `failRun("save_failed")` (HTTP `500`), но тексты, `pipeline_stats` и `costs` уже сохранены шагом 3.4 и не затираются.

### 3.7 `failRun`

- Меняет только `status = "FAILED"` и `error = <код>` (guard: строка в `PROCESSING`). `stage` остаётся последним значением — по нему видно, где упало.
- Не трогает `text_before`, `text_after`, `llm_diff`, `prompt_version`, `content_hash`, `pipeline_stats`, `costs`. Текущее обнуление полей и запись `updatedAt` убрать.
- Проходит через DB-ретрай. Если запись `FAILED` не удалась после всех попыток, исходная ошибка сценария всё равно возвращается клиенту с прежним HTTP-кодом, а ошибка записи логируется (не подменяем код ошибки пользователю).

### 3.8 Сводная таблица записей

| Момент | Операция | Что пишется |
|---|---|---|
| Создание run (voice) | `INSERT` | `status=PROCESSING`, `source=voice`, `stage=stt`, `text_before=null`, `costs={}` |
| Создание run (text) | `INSERT` | `status=PROCESSING`, `source=text`, `stage=validation`, `text_before=<вход>`, `costs={}` |
| Whisper вернул текст (voice) | `UPDATE` + ретрай | `stage=validation`, `text_before=<транскрипт>`, `costs.speechToText` |
| Cleaner / Autofix | — | ничего |
| ValidationRun `ok` | `UPDATE` + ретрай | `stage=saving`, `text_after`, `llm_diff`, `prompt_version`, `content_hash`, `pipeline_stats`, `costs` (+`validationRun`) |
| Финальный шаг | транзакция + ретрай | `status=DONE`, `stage=done`, `error=null`; insert контекста; архивация окна |
| Ошибка | `UPDATE` (`failRun`) + ретрай | `status=FAILED`, `error=<код>`; остальные поля и `stage` сохраняются |

### 3.9 Ретраи записей в БД

- Добавить в `shared/lib/retry.ts` (экспортировать рядом с `withRetry`) хелпер `withDbRetry` на базе `withRetry`: `attempts = 3`, `delayMs = 1000`, свой предикат `isRetryableDbError`. Предикат должен покрывать ошибки соединения/недоступности Postgres (коды `pg`: класс `08`, `57P01`–`57P03`, `53300`, а также `ECONNRESET`, `ETIMEDOUT`, `ECONNREFUSED`, `fetch failed`/timeouts из `isRetryableError`); нарушения ограничений/уникальности ретраить бессмысленно.
- Через `withDbRetry` обернуть **каждую** запись жизненного цикла run: создание, обновление после Whisper, сохранение результата ValidationRun, финальную транзакцию, `failRun`. Ретраится только сама DB-операция; вызовы LLM/STT повторно не запускаются.
- Ошибки после исчерпания попыток пробрасываются (исключение — `failRun`, см. 3.7). Существующий `console.warn` из `withRetry` оставить для наблюдаемости.
- Не оборачивать в `withDbRetry` чтение ассистента `getMainAssistantOrThrow` и read-only запросы истории (если только исполнитель не решит, что это не мешает; по умолчанию — только записи).

### 3.10 Что не меняется

- HTTP-эндпоинты и их компактные ответы (`/api/voice/transcriptions`, `/api/assistant/text-inputs`, `/api/assistant/runs*`, `/api/assistant/models`).
- Окно контекста (20 записей) и логика архивации.
- Промпты, критерии Validate, guard, DiffApply.
- Зависшие `PROCESSING` остаются как есть, recovery не делаем.

---

## 4. Costs в `assistant_runs`

### 4.1 Формат и типы

- `costs` в `assistant_runs` — JSON-объект типа `AssistantCostBreakdown` (record «этап → стоимость этапа»), типы остаются в `features/assistant/models/types.ts`.
- Ключи этапов: `speechToText` (Whisper/STT) и `validationRun` (LLM-валидатор). Ключ `validationRun` сохраняем; новые будущие этапы добавляются новыми ключами без изменения таблицы.
- Общие поля стоимости этапа: `providerId`, `modelId` (фактическая ответившая модель), `costUsd`, `promptTokens`, `completionTokens`, `reasoningTokens`, `requests` (как в текущем `AssistantStageCost`).
- Для STT добавить в тип этапа дополнительные данные: routing-провайдер (`deepinfra`/`together`, если известен) и длительность/секунды аудио из usage (если провайдер вернул); токеновые поля для STT могут быть `null`.
- Для LLM при использовании fallback: `costs.validationRun.modelId` — фактическая ответившая модель; если в рамках repair-цикла отвечали разные модели, нужна разбивка по моделям (например, необязательное поле с map по `modelId` с теми же полями стоимости), при этом агрегированные поля этапа остаются. Провайдер LLM — `claudehub`.
- В `assistant_runs.created_at` уже есть время прогона — отдельные отметки времени для цен не нужны.

### 4.2 Как накапливается и когда пишется

- `assistant-run` держит накопитель costs в памяти на время прогона (изначально пустой объект). Каждая запись прогресса пишет **весь накопленный объект** в `assistant_runs.costs` (без чтения из БД и merge на стороне SQL):
  - после Whisper — `{ speechToText: ... }`;
  - после ValidationRun — `{ speechToText, validationRun }` (ключ `validationRun` приходит из результата ValidationRun, как и сейчас).
- При успешном ValidationRun стоимость LLM попадает в БД тем же `UPDATE`, что и `text_after`/`pipeline_stats` (шаг 3.4), то есть до финальной транзакции. Даже если финальный шаг упадёт, стоимость уже сохранена.
- Вставку в `assistant_costs` из `persist-run.ts` убрать; финальная транзакция больше не пишет стоимости.
- Стоимость фиксируется по успешным ответам провайдеров (там, где есть usage). Неуспешные попытки без usage отдельно не тарифицируются; диагностика попыток/фолбэков идёт в `pipeline_stats`/результатах этапов.

### 4.3 STT cost (OpenRouter)

- По документации OpenRouter ответ transcription API содержит `usage` (секунды аудио, токены, стоимость в USD). Адаптеру нужно парсить `usage` вместе с `text` и прокидывать в результат STT (`SttTranscriptionResult`), оттуда — в observer и в `costs.speechToText`.
- Точные имена полей `usage` в реальном ответе проверить на тестовом запросе (см. раздел 9). Маппинг сделать устойчивым: если usage отсутствует или поле не число — не валить прогон, записать `costUsd: null` (и `null` в токенах/секундах), но сохранить модель, routing-провайдер и число запросов.
- Если usage не содержит стоимость, но есть секунды, можно использовать `durationMs` из запроса (сейчас он есть в `VoiceInputRequest`, но не передаётся в `VoiceRunInput`/адаптер — при необходимости прокинуть) как справочные данные; расчёт цены по тарифу допустим только как явно заданная константа в registry/env, не захардкоженная в логике.

### 4.4 LLM cost и fallback

- `runLlmRun` уже суммирует `usage` по ответам и хранит `lastModel`. Расширить его так, чтобы usage накапливался по фактической модели ответа (`usageByModel` или аналог), а итоговый `model` был фактически ответившей моделью.
- В `validation-run/index.ts` убрать захардкоженную дефолтную модель `MODEL_CATALOG["deepseek-v4.1-flash"]` (её заменяет новая primary-модель или фактическая модель из результата LLM) и строить `costs.validationRun` из фактического usage и модели.
- `pipelineStats.llm` сохраняет текущие поля (`model`, `attempts`, `repairUsed`, `errors`, `usage` и т. д.) и дополняется сведениями о fallback (`attemptedModels`/`fallbackUsed` — см. раздел 5).

---

## 5. Fallback для LLM

### 5.1 Registry моделей

В `features/assistant/models/registry.ts`:

- Удалить ключ `deepseek-v4.1-flash` и заменить его на `deepseek-v4.1-flash-1017` (провайдер `claudehub`, человекочитаемое имя).
- Добавить модели `Qwen-3.8-Max` (точное имя, как указано) и `kimi-k3.1-pro` с `providerId: "claudehub"`, `kind: "language-model"`.
- `BASE_CASES.transcriptStep.models` = `[deepseek-v4.1-flash-1017, Qwen-3.8-Max, kimi-k3.1-pro]` — единый редактируемый порядок цепочки.
- Все ссылки на старый ключ обновить: `shared/lib/env.ts`, `validation-run/index.ts`, `apps/api/tests/claudehub-llm.test.ts`, `Data/voice-step/run-benchmark.ts` (строка отчёта с названием LLM-модели).
- `getPublicModelSettings()` продолжает возвращать совместимую форму: `providers`, `models` (новые модели появятся автоматически), `cases[transcriptStep].models` (вся цепочка), `transcriptionModel` (primary whisper id). Если добавляются новые поля про цепочки/провайдеров — только аддитивно; существующий тип `AssistantModelSettings` в вебе не ломать.

### 5.2 Конфиг под конкретную модель

- `getLlmConfig()` в `shared/lib/env.ts` сейчас собирает конфиг с моделью `models[0]`. Нужен способ собрать `LlmConfig` для заданного `ModelDefinition` (модель и провайдер из registry, остальные параметры из env как сейчас). Старый вызов для primary можно сохранить, чтобы не ломать существующих потребителей/тесты.
- `ConfigError` (нет ключа/URL) не маскируется fallback-ом — это ошибка конфигурации, она пробрасывается сразу.
- Все три LLM-модели используют провайдера `claudehub` (`CLAUDEHUB_API_KEY`, `CLAUDEHUB_BASE_URL`). Если какая-то модель окажется на другом провайдере, это должно выражаться через `providerId` в registry и конфиг-хелпер, а не отдельной веткой логики.

### 5.3 Цепочка вызовов

- `chatCompletion` в `integrations/llm/openai-compatible-llm.ts` остаётся низкоуровневым вызовом **одной** модели и сохраняет внутренний `withRetry` (3 попытки, 1 с).
- Цепочку реализует адаптер, передаваемый в `runLlmRun` как `deps.callModel` (сейчас это `claudeHubLlm`): последовательно перебирает модели из `BASE_CASES.transcriptStep.models`:
  1. собрать `LlmConfig` под модель;
  2. вызвать `chatCompletion` (внутри — до 3 транспортных попыток);
  3. при успехе вернуть ответ, содержащий фактическую модель и (опционально) `attemptedModels`/`fallbackUsed`;
  4. если модель исчерпала попытки (транспорт/таймаут/429/5xx/пустой ответ/ошибка модели) — перейти к следующей;
  5. если все модели исчерпаны — выбросить последнюю ошибку; `runLlmRun` ловит её и возвращает `llm_unavailable`.
- `runLlmRun` при выбрасывании исключения `callModel` по-прежнему сразу возвращает `llm_unavailable` (без repair) — с уже накопленными usage/правками. Это сохраняет текущую деградацию: ValidationRun отдаёт безопасный текст после Autofix, run `DONE`, ошибка в stats.
- Логические ошибки ответа (невалидный JSON, схема, guard, частичное применение правок) **не** переключают модель: ими занимается существующий repair-цикл `runLlmRun` (до 3 обращений). Каждый repair-вызов заново проходит цепочку с primary-модели.
- `ConfigError` не переключает модель и не ретраится.
- Чтобы было видно срабатывание fallback: расширить `LlmModelResponse` (и `ChatCompletionResult`) опциональными полями с перечнем опробованных моделей/признаком fallback; `LlmRunResult` получает `attemptedModels`/`usageByModel` (имена на усмотрение исполнителя), которые попадают в `pipeline_stats.llm` и учитываются в `costs` (раздел 4.4).

---

## 6. STT: провайдеры и fallback

### 6.1 Registry провайдеров и цепочки

- В `features/assistant/models/registry.ts` описать routing-провайдеров OpenRouter как данные: канонические slug'и `deepinfra` (отображаемое имя DeepInfra) и `together` (Together). OpenRouter использует slug'и в нижнем регистре; человекочитаемые имена — для отображения/логов.
- В `MODEL_CATALOG` добавить `openai/whisper-large-v3-turbo` (`providerId: "openrouter"`, `kind: "speech-to-text"`).
- Цепочку транскрибации задать данными в registry, например отдельной константой/кейсом: упорядоченный список кандидатов `{ model, provider, attempts: 1 }`:
  1. `openai/whisper-large-v3` + `deepinfra`;
  2. `openai/whisper-large-v3` + `together`;
  3. `openai/whisper-large-v3-turbo` + `deepinfra`.
- Все модели/провайдеры/порядок меняются только здесь, без правок логики адаптера. `transcriptionModel` в `getPublicModelSettings()` остаётся id основной модели (`openai/whisper-large-v3`), чтобы веб-настройки не сломались.
- `getSttConfig()` в `shared/lib/env.ts` перестаёт быть источником единственной модели: он отдаёт только параметры провайдера OpenRouter (base URL, `OPENROUTER_API_KEY`, язык, таймаут). Модель и provider-кандидат приходят из registry.

### 6.2 Поток вызова

- `whisperStt.transcribeAudio` перебирает кандидатов из registry последовательно. На каждого кандидата — **один** запрос транскрибации:
  1. primary-модель у DeepInfra — 1 запрос;
  2. если первый запрос не прошёл (ошибка провайдера/HTTP, таймаут, пустой ответ/пустой текст) — **сразу** переключаем провайдера: та же модель `openai/whisper-large-v3` у Together — 1 запрос (без трёх повторов у одного провайдера);
  3. если и это не прошло — fallback-модель `openai/whisper-large-v3-turbo` у DeepInfra (только этот провайдер) — 1 запрос;
  4. если все кандидаты исчерпаны — выбросить ошибку; `voice-run` превращает её в `VoiceRunError("stt_failed")`.
- Существующий `withRetry` вокруг одного и того же STT-запроса убрать/заменить перебором кандидатов. Если позже понадобятся повторы на кандидата, поле `attempts` в registry уже есть.
- Явная фиксация провайдера в запросе: передавать в OpenRouter routing-предпочтение `{ only: [slug], allow_fallbacks: false }` (в multipart — полем `provider` с JSON-строкой). **Это нужно проверить** реальным запросом: документация провайдер-роутинга перечисляет Chat/Responses/Messages/Image/Video, а для transcription API `provider` в основном описан для policy/options (см. раздел 9). Если multipart-поле не применяется или игнорируется, перейти на документированный JSON-вариант тела запроса (`model`, `input_audio: { data: base64, format }`, `provider`) с той же последовательностью кандидатов. Конструирование поля провайдера изолировать в одном месте адаптера, чтобы смена транспорта была локальной.
- Результат STT должен содержать: текст, фактическую модель, фактического routing-провайдера (DeepInfra/Together), usage/стоимость (если есть). Для этого расширить `SttAdapter` в `voice-input/model/types.ts` (возвращать структурированный результат вместо строки) и прокинуть его в `VoiceRunResult.steps.speechToText` и observer hook. Обновить фейки в тестах (`voice-run.test.ts`). Публичный компактный HTTP-ответ не меняется.
- Проверка на пустой текст (`hasLetters`) остаётся в `runVoiceRun` после STT; пустой транскрипт — `empty_transcript` с уже записанным `text_before`.

---

## 7. Организация кода, типы, конфигурация, комментарии

- Сохранять FSD-слои: `app` — только транспорт; `features` — сценарии; `entities` — SQL-репозитории; `integrations` — обёртки внешних API (OpenRouter/ClaudeHub); `shared` — env, ошибки, ретраи. Зависимости направлены вниз; пайплайн без БД.
- Типы размещать в предназначенных для них файлах:
  - `entities/assistant-run/model/types.ts` — `AssistantRun`, `AssistantRunSource`, `AssistantRunStage` (без `updatedAt`, с `source`, `stage`, `costs`);
  - `features/assistant/models/types.ts` — `AssistantCostBreakdown`, `AssistantStageCost` (включая STT-поля и fallback-разбивку), `LlmUsageTotals`;
  - `features/assistant/voice-input/model/types.ts` — `SttAdapter`, `SttTranscriptionResult`; `voice-run/types.ts` — observer и расширенный `steps.speechToText`;
  - `features/assistant/voice-input/validation-run/llm-run/types/index.ts` — `LlmModelResponse`, `LlmRunResult` (метаданные fallback/usageByModel);
  - ответы и интерфейсы репозиториев — рядом с соответствующими репозиториями/типами сущностей.
- Конфигурация отдельно от бизнес-логики: registry (`models/registry.ts`) хранит модели, провайдеров и цепочки; `assistant-run/model/config.ts` — константы стадий/источников; `shared/lib/env.ts` и `integrations/*/config.ts` — только env/таймауты/параметры транспорта. Не дублировать списки моделей/провайдеров в адаптерах, тестах и UI.
- Переиспользовать существующие `withRetry`, `isRetryableError`, `AdapterError`, `ConfigError`, `assistantContextRepository`, `hashTranscript`, `buildStats`; не создавать параллельные механизмы.
- Комментарии — только там, где решение неочевидно: например, почему observer вызывается до проверки `hasLetters` (чтобы сохранить `text_before` пустого транскрипта), почему STT меняет провайдера сразу после одной неудачной попытки, почему costs пишутся до финальной транзакции, почему логические ошибки LLM не переключают модель и какие ошибки ретраит `withDbRetry`. Очевидные действия не комментировать.

---

## 8. Вне рамок плана

- Live-прогресс в API/UI (эндпоинты истории по-прежнему отдают только `DONE`), новые поля в компактном HTTP-ответе.
- Восстановление/очистка зависших `PROCESSING`.
- Сохранение промежуточных текстов Cleaner/Autofix и их отдельные этапы в БД.
- Изменения промптов, критериев Validate, guard, DiffApply, окна контекста.
- Работа с документацией (README, заметки о фиче) — готовится отдельно после реализации.
- Применение миграции к реальной БД (`db:migrate`) — делает владелец окружения.
- Изменение `updated_at` у `assistants` и `prompts`.

---

## 9. Неопределённости и что проверить при реализации

1. **Роутинг провайдеров OpenRouter для audio transcriptions.** Нужно реальным запросом проверить, что multipart-поле `provider` с `{ only: [slug], allow_fallbacks: false }` применяется на `/audio/transcriptions`. Если OpenRouter его игнорирует или отклоняет — перейти на JSON-тело с `input_audio` (base64) и тем же `provider`-объектом. До подтверждения нельзя считать выбор DeepInfra/Together гарантированным.
2. **Формат `usage` в ответе OpenRouter transcription API.** По документации usage содержит секунды, токены и стоимость в USD, но точные имена полей и их наличие для каждого провайдера нужно проверить на реальном ответе; маппинг должен допускать отсутствие usage без падения прогона.
3. **Точные ID моделей ClaudeHub.** `deepseek-v4.1-flash-1017`, `Qwen-3.8-Max`, `kimi-k3.1-pro` указаны владельцем; перед боевым использованием стоит проверить, что ClaudeHub принимает именно эти slug'и. Исправление делается в одном месте — registry.
4. **Провайдер LLM-моделей.** План исходит из того, что все три LLM-модели доступны через ClaudeHub (`CLAUDEHUB_API_KEY`, `CLAUDEHUB_BASE_URL`). Если для fallback-моделей нужен другой провайдер/ключ, это выражается через `providerId` модели в registry и конфиг-хелпер, а не отдельной логикой.
5. **Ошибки, при которых переключаем кандидата STT.** Принято: любой неуспешный запрос кандидата (HTTP-ошибка, таймаут, пустой ответ/текст) ведёт к переходу на следующего кандидата. Если на практике понадобится не переключаться на некоторые 4xx (например, ошибка формата запроса), это уточняется отдельно.

---

## 10. Тестирование и проверки

Минимальный набор, без новой тестовой инфраструктуры (только vitest в `apps/api`).

### 10.1 Обязательные команды

- `pnpm --filter @ai-assistant/api typecheck` (или корневой `pnpm typecheck`, если затронут веб).
- `pnpm --filter @ai-assistant/api test`.
- Миграцию не запускать.

### 10.2 Обновить существующие тесты

- `apps/api/tests/claudehub-llm.test.ts` — новый ключ primary-модели, форма `LlmConfig`, mock SSE с новой моделью.
- `apps/api/tests/voice-run.test.ts` — новый структурированный результат фейкового STT (текст + модель/провайдер/usage), проверка вызова observer до валидации (включая случай пустого транскрипта: observer получил текст, затем ошибка `empty_transcript`).
- `apps/api/tests/finalization.test.ts` — актуальные модели/стоимости; при необходимости убедиться, что `validationRun` cost строится из фактической модели/usage.
- `apps/api/tests/retry-window.test.ts` — добавить/расширить проверку `withDbRetry` (3 попытки с паузой 1 с, ошибка после исчерпания; неретраибельный случай, если предикат его исключает).

### 10.3 Новые минимальные тесты

- **LLM fallback**: primary отвечает — fallback не вызывается; 3 неудачные попытки primary → отвечает `Qwen-3.8-Max`; все три модели исчерпаны → `llm_unavailable`; `ConfigError` не приводит к fallback; логическая ошибка (невалидный JSON) не переключает модель, а уходит в repair.
- **STT fallback**: первый кандидат (`large-v3` + `deepinfra`) падает → успех на `large-v3` + `together`; при отказе всех — `stt_failed`; в запросе присутствует поле `provider` с нужным slug; usage из ответа попадает в результат/costs.
- **Персистентность AssistantRun** (с моками репозитория/пайплайна): для voice порядок записей — создание (`stt`, `text_before=null`) → после STT (`validation`, `text_before=<транскрипт>`, `costs.speechToText`) → после ValidationRun (`saving`, `text_after`, `llm_diff`, `prompt_version`, `content_hash`, `pipeline_stats`, `costs.validationRun`) → финальный шаг (`DONE`, `done`, контекст); для text — `text_before` пишется при создании; `empty_transcript` сохраняет `text_before`; `failRun` ставит только `FAILED` + `error` и не затирает поля; падение финального шага приводит к `save_failed`, но поля и costs остаются.
