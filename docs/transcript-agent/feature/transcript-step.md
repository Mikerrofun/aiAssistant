---

**Дата:** 22.12.2026
**Теги:** #features #transcript-agent #voice-input

---

# Голос/текст → финальный транскрипт (срез 1 transcript agent)

## 1. Зачем

До среза `/voice` работал на моках: реальной записи, сервера и хранения транскриптов не было. Срез закрывает вход transcript agent: запись с микрофона или готовый текст уходят по HTTP в отдельный сервер `server/`, речь распознаётся Whisper-совместимым STT, текст проходит Cleanup → Autofix → LLM → Diff → Finalize, прогон сохраняется в Postgres (Supabase), а `/voice/review` показывает финальный транскрипт и историю успешных прогонов. Разбор задач, проекты и proposals — следующий этап; `assistants.prompt_version` и `assistants.tools` — задел под него.

## 2. Где/что уже было

- `DATABASE_URL` приходит из окружения проекта, сервер читает её сам через `getDatabaseUrl()` (проверяет префикс `postgres(ql)://` и отсутствие шаблона). Адрес API для фронтенда — `NEXT_PUBLIC_API_URL`, по умолчанию `http://localhost:4000`.
- Страницы `/voice` и `/voice/review`, компоненты рекордера (`src/features/voice-recording/ui/`) и примитивы дизайн-системы (`SegmentedTabs`, `Card`, `PageHeading`, `EmptyState`, `Field`/`Textarea`, `formatDateTime`) уже были. `VoiceRecorder` остался презентационным, логика записи переехала в `useVoiceRecorder`.
- Моки (`src/mock`, `public/mock`, `voiceDraft`, `voice-draft-review`, `installMockData()` в app shell) удалены; бэкенда, Drizzle-схемы и миграций до среза не было.

## 3. Архитектура

```text
server/
├── app/routes/         — HTTP (Fastify): voice, text, runs; CORS и ошибки в app.ts
├── features/voice-input/
│   ├── model/          — use cases, finalizeAndPersist, оркестратор, persistRun,
│   │                     история, валидация входа, конфиг, типы
│   └── lib/            — чистое ядро: cleaner → autofix → llm → diff → finalize
├── entities/           — репозитории Drizzle: assistant, prompt, assistant-run, assistant-context
├── integrations/       — Groq whisperStt, ClaudeHub claudeHubLlm
└── shared/             — env, errors, retry, db (client, schema, seed)
```

|Модуль / функция|Ответственность|Контракт|
|---|---|---|
|`acceptVoiceInput` / `acceptTextInput`|Сценарии входа: ассистент `main`, `PROCESSING`-прогон, STT (голос), финализация|вход → `AcceptedRun`|
|`finalizeAndPersist`|Запуск конвейера, фиксация ошибок, сохранение|`{ runId, assistantId, rawText, deps? }` → `AcceptedRun`|
|`runFinalization`|Оркестратор конвейера|`rawText`, `FinalizationDeps` → `FinalizationResult`|
|`runCleanup` / `runAutofix`|Чистка по реестру правил / цикл Validate ⇄ починка|`text` → `CleanupResult` / `AutofixResult`|
|`runLlmCleanup`|Вызов модели с self-repair|`{ text, promptText, callModel, config? }` → `LlmCleanupResult`|
|`applyReplaceEdits` / `persistRun`|Применение правок / транзакция `DONE` + контекст|`LlmEdit[]` → `{ text, applied, skipped }` / `PersistRunInput` → `{ createdAt }`|

Жизненный цикл: `PROCESSING` → `DONE` (сохранение прошло) или `FAILED` (ошибка любого этапа). `DONE`-прогон получает запись в `assistant_context` со статусом `IN_CONTEXT`; вытесненные за окно из 20 последних переводятся в `ARCHIVED`. Зависимости: `app → features → entities → shared`, `features → integrations`. Ядро (`cleaner`, `validate`, `diff`, окно контекста) не зависит от БД, сети и HTTP — 68 тестов `server/tests` идут без инфраструктуры. Транспортные повторы всех обращений к моделям идут через общий `withRetry` (`shared/lib/retry.ts`: 3 попытки, пауза 1 с).

## 4. Реализация

### 4.1. HTTP-слой и валидация входа

`app/index.ts` вызывает `loadProjectEnv()` (корневой `.env.development.local`, затем `server/.env`), создаёт приложение и слушает `PORT` (4000 по умолчанию) с graceful shutdown. `app.ts` настраивает CORS (origin из `APP_ORIGINS`, по умолчанию `http://localhost:3000`; методы `GET`, `POST`), `@fastify/multipart` (`fileSize: MAX_AUDIO_BYTES`, `files: 1`), `/health`, роуты и error handler. Ошибки всегда `{ "error": { "code": "...", "message": "..." } }`: `AppError` — со своим статусом; лимиты multipart (`FST_REQ_FILE_TOO_LARGE`, `FST_FILES_LIMIT`, `FST_PARTS_LIMIT`) → `400 invalid_audio` «Слишком длинная запись»; прочие 4xx Fastify → `400 invalid_request`; остальное → `500 internal_error` «Сервис временно недоступен»; неизвестный путь → `404 not_found`. Авторизации в срезе нет — она запланирована со следующим этапом (Telegram `initData` + allowlist).

|Метод и путь|Вход → выход|Примечание|
|---|---|---|
|`POST /api/voice/transcriptions`|multipart `audio` + `durationMs` → `{ id, text, createdAt }`|прочие файлы игнорируются|
|`POST /api/assistant/text-inputs`|JSON `{ text }` → `{ id, text, createdAt }`|берётся `request.body?.text`|
|`GET /api/assistant/runs?limit=50`|— → `{ runs: [...] }`|дефолт 50, максимум 200; не число или `< 1` → `400 invalid_limit`|
|`GET /api/assistant/runs/:id`|— → `{ run: {...} }`|невалидный UUID или не `DONE` → `404 run_not_found`|

`voice.routes.ts` собирает буфер и MIME и до создания прогона вызывает `validateAudioMeta`: базовый MIME (до `;`) из `ALLOWED_AUDIO_MIME_TYPES` (`audio/webm`, `audio/ogg`, `audio/mp4`, `audio/mpeg`, `audio/wav`), размер `0 < size ≤ 20 МБ`, `durationMs` (если передан) конечен, `> 0` и `≤ 5 мин`. Ошибки → `400 invalid_audio`: «Неподдерживаемый формат», «Слишком длинная запись», «Некорректная длительность записи». Длительность дальше не используется и не хранится.

`validateTextInput` требует строку, у которой `trim()` непуст, есть буква (`hasLetters`) и длина после `trim()` ≤ `MAX_TEXT_LENGTH = 10 000`; иначе `400 invalid_text` «Введите текст» / «Слишком длинная запись». В пайплайн передаётся исходное, нетримленное значение.

### 4.2. Use cases и `finalizeAndPersist`

`acceptVoiceInput` (`model/accept-voice-input.ts`): ассистент `main` → `PROCESSING`-прогон → `whisperStt.transcribeAudio` → `hasLetters(rawText)` → `finalizeAndPersist`. Исключение STT → `safeFailRun(runId, { error: "stt_failed" })` (без `text_before`) и `502 stt_failed` «Не удалось распознать, попробуйте ещё раз». Нет букв → `safeFailRun` с `error: "empty_transcript"` и `textBefore`, затем `422 empty_transcript` «Не удалось распознать речь». `acceptTextInput`: `validateTextInput` (до создания прогона), затем ассистент → `PROCESSING`-прогон → `finalizeAndPersist`; STT не вызывается.

Общее в `model/process-run.ts`: `getMainAssistantOrThrow()` (`assistants.key = "main"`; сбой БД → `503 service_unavailable`, нет строки → `503 assistant_not_configured`), `createProcessingRunOrThrow` (сбой → `503`), `safeFailRun` (best-effort запись `FAILED`; исключения глушатся, чтобы не подменить исходную ошибку), `defaultFinalizationDeps()` (`promptsRepository` + `claudeHubLlm`; Groq используется отдельно только в `whisperStt`).

`finalizeAndPersist` вызывает `runFinalization(input.deps ?? defaultFinalizationDeps())` и переводит результат в HTTP-исходы: `TranscriptPipelineError("prompt_not_configured")` → `safeFailRun(prompt_not_configured)` → `500`; прочее исключение → `safeFailRun(pipeline_failed)` → `500 pipeline_failed`; `outcome: "empty_text"` → `safeFailRun({ textBefore, error: "empty_text", pipelineStats })` → `422 empty_text`; `outcome: "ok"` → `persistRun({ … textAfter, llmDiff, promptVersion: result.promptVersion ?? "1", contentHash: hashTranscript(textAfter), pipelineStats })` → `{ id: runId, text: textAfter, createdAt }`, а ошибка сохранения → `safeFailRun(save_failed)` → `500 save_failed`. `safeFailRun` выставляет `status: "FAILED"`, `error`, опционально `textBefore`/`pipelineStats`, обнуляет `textAfter` и `contentHash` и обновляет только строки в `PROCESSING`.

### 4.3. Оркестратор `runFinalization`

```ts
// server/src/features/voice-input/model/orchestrator.ts
const cleanup = runCleanup(rawText);
const autofix = runAutofix(cleanup.text, rawText.length);

if (hasViolation(autofix.validation, "V16")) {
  return finalizeTranscript({
    outcome: "empty_text", textBefore: rawText, textAfter: autofix.text,
    llmDiff: null, promptVersion: null,
    stats: buildStats({ rawText, cleanup, autofix, llm: null, textAfter: autofix.text }),
  });
}

const prompt = await deps.prompts.getByName(PROMPT_NAMES.transcriptCleanup);
if (!prompt) throw new TranscriptPipelineError("prompt_not_configured");

const llm = await runLlmCleanup({ text: autofix.text, promptText: prompt.text, callModel: deps.callModel });

const applied = llm.edits ? applyReplaceEdits(autofix.text, llm.edits) : null;
const usable = applied !== null && hasLetters(applied.text);
const textAfter = usable ? applied.text : autofix.text;
/* llmStatus / llmErrorCode — см. ниже */
return finalizeTranscript({
  outcome: "ok", textBefore: rawText, textAfter, llmDiff: llm.edits ?? null,
  promptVersion: prompt.fileVersion, stats: buildStats({ /* ... */ textAfter }),
});
```

Порядок этапов жёсткий; промежуточные тексты в БД не пишутся — только итог и статистика. Статус LLM в `stats`: `applied === null` (модель недоступна или ответ не принят) → `reverted`, `errorCode` из `runLlmCleanup` (`llm_unavailable` / `llm_invalid_response`), `llmDiff = null`, `textAfter = autofix.text`; `applied !== null`, но в итоге нет букв → `reverted`, `errorCode = "llm_emptied_text"`, `textAfter = autofix.text`, `llmDiff` сохраняется; иначе → `ok`, `errorCode = null`, `textAfter = applied.text`. `promptVersion` берётся из `prompts.file_version`. Отсутствие строки `transcript_cleanup` — единственная ошибка оркестратора, фолбэка нет.

### 4.4. Cleaner — детерминированная чистка

`lib/cleaner/rules.ts` — плоский реестр `CLEANUP_RULES: CleanupRule[]` (`{ id, group, apply }`) в строгом порядке групп: **mechanical** (`m-*`) → **file** (`f-*`) → **defects** (`d-*`) → **speech** (`s-*`) → повторные `m-whitespace`, `m-blank-lines`. `runCleanup` прогоняет реестр и копит `changedRules: { id, charsDelta }[]` (дельты суммируются по `id`); `applyRulesById(text, ruleIds)` применяет только выбранные id в порядке реестра — это вход для autofix.

`cleaner/helpers.ts` — защита фрагментов: `findProtectedRanges` (URL, `www.`, e-mail, домены, пути; пересечения сливаются), `transformOutsideProtected`, `tokenizeWords`/`replaceTokens`, `hasLetters`, `countLetters` (доля кириллицы), `isAllCapsWord`, `previewSample`. Все `d-*` и `s-*` правила работают вне защищённых диапазонов.

- **mechanical**: BOM и `\r\n`/`\r`; HTML-теги (`<br>` и блочные → перенос, прочие удаляются) и entities; невидимые символы, `\uFFFD`, неразрывные пробелы; пробелы и табы в строке; не больше двух пустых строк, без пустых по краям.
- **file**: `f-page-numbers` — только отдельные строки-номера (`12`, `— 7 —`, `Стр. 42`, `Page 3 of 40`); `f-headers-footers` — строки ≤ 80 символов, встретившиеся ≥ 3 раз как целые (цифры → `#`); `f-dehyphenate` склеивает `слово-\nслово`, сохраняя дефис для частиц из списка; `f-hard-wraps` выключен (`JOIN_HARD_WRAPS = false`); `f-toc-dots` — точки-заполнители перед номером.
- **defects**: гомоглифы по преобладающему алфавиту токена; стык кириллицы и латиницы; обрезанные слова; ложные старты с тире/запятой (слова отмены `нет`, `не`, `точнее`, `вернее`, `то есть`) и обрывок с тире; заикание (`п-п-привет` → `привет`, `э-э-э` не трогается — повтор короче двух букв); повторы слов (исключения `очень`, `чуть`, `еле`); многоточия подвисаний; висячие предлоги (`HANGING_PREPOSITIONS`); пробелы у пунктуации и слэша; повторы пунктуации; строки-разделители.
- **speech**: словари `speech-fillers.ts` — единый источник для cleaner и validate: `FILLERS_ALWAYS` (везде), `FILLERS_MULTIWORD_ANYWHERE` (в любом месте), `FILLERS_POSITIONAL` (в границах фраз, между запятыми и тире), `FILLERS_KEEP` (не удаляются; «ну и» — исключение для «ну»). При удалении в начале фразы следующее слово капитализируется. `s-elongated` сжимает растянутые буквы (`ссссупер` → `супер`) и `слово-о-о`, пропуская верхний регистр; `s-punct-fix` убирает `,,`, поднимает регистр после `.!?…`, снимает запятую после «И/А/Но» в начале фразы.

### 4.5. Validate и Autofix

`validate(text, { sourceLength? })` возвращает `{ ok, violations }`, нарушение — `{ criterion, count, samples, fixable, severity }`; `ok` истинно, только если нет нарушений уровня `error`. Критерии:

|Критерий|Что проверяет|Уровень / fixable|
|---|---|---|
|V1–V10|HTML/entities, пробелы по краям строк, 3+ пустые строки, двойные пробелы, `\uFFFD`, невидимки; смешение алфавитов в токене и пробелы у пунктуации/слэша (V8, V10 — вне защищённых диапазонов); висячий предлог|error / true|
|V11–V15|паразиты ALWAYS и позициональные/multiword; повторы слов, заикание, обрывки; строка-номер или строка-разделитель|error / true|
|V16|в тексте нет ни одной буквы|error / **false**|
|V17, V18|доля кириллицы < 50 %; удалено > 40 % от `sourceLength`|warning / false|
|V19, V20, V22|ложные старты; растянутые буквы; многоточие перед запятой, дубли и многоточие между словами|error / true|

`hasViolation(report, "V16")` — признак `empty_text` для оркестратора; предупреждения V17/V18 не влияют на `ok` и не запускают починку. `runAutofix(text, sourceLength)` — цикл до `AUTOFIX_MAX_PASSES = 3`: для каждого `error`-нарушения с `fixable: true` правила берутся из `CRITERION_RULES[violation.criterion]` (`V12 → s-fillers-delimited`, `V15 → f-page-numbers, d-empty-markers` и т. д.) и применяются через `applyRulesById`. Если текст прохода не изменился, цикл останавливается после повторной валидации. Возвращает `{ text, passes, appliedRules, validation }`; сходится при `ok`, при отсутствии применимых правил (например, остался только V16) или изменений.

### 4.6. LLM-этап и self-repair

`runLlmCleanup({ text, promptText, callModel, config? })` собирает `[system: promptText, user: text]` и делает до `maxRepairAttempts` обращений. Лимиты из env: `LLM_MAX_REPAIR_ATTEMPTS` (3), `LLM_MAX_EDITS` (200), `LLM_MAX_EDIT_LENGTH` (2000).

```ts
// server/src/features/voice-input/lib/llm/index.ts
for (let attempt = 1; attempt <= config.maxRepairAttempts; attempt++) {
  let rawContent: string;
  try {
    const response = await input.callModel({ messages });
    rawContent = response.rawContent;
    lastModel = response.model ?? null;
  } catch {
    return { status: "reverted", edits: null, attempts: attempt, repairUsed: attempt > 1,
      errorCode: "llm_unavailable", errors: [], model: lastModel };
  }

  const checked = checkResponse(rawContent, input.text, {
    maxEdits: config.maxEdits, maxEditLength: config.maxEditLength,
  });
  if (checked.ok) {
    return { status: "ok", edits: checked.edits, attempts: attempt, repairUsed: attempt > 1,
      errorCode: null, errors: [], model: lastModel };
  }

  lastErrors = checked.errors;
  if (attempt === config.maxRepairAttempts) break;
  messages.push({ role: "assistant", content: rawContent });
  messages.push({ role: "user", content: buildRepairMessage(checked.errors) });
}
```

Транспортные сбои (таймаут, 5xx, 429, сеть) повторяет `withRetry` внутри адаптера; если вызов всё равно бросил, `runLlmCleanup` сразу возвращает `llm_unavailable` без self-repair. Self-repair — только для ответов, не прошедших проверку: модель получает свой предыдущий ответ (`assistant`) и список ошибок (`buildRepairMessage`) и отвечает заново. Исчерпание попыток → `reverted`, `llm_invalid_response`, `attempts = maxRepairAttempts`, `repairUsed: true`, в `errors` — ошибки последней проверки.

`checkResponse(rawContent, text, limits)`: `parseResponseJson` снимает обёртку ```` ```json … ``` ```` и делает `JSON.parse`, при неудаче — подстрока от первого `{` до последнего `}`; затем `createLlmEditsSchema` (Zod: `{ edits: [{ input: 1..maxEditLength, replace: 0..maxEditLength }] }`, не длиннее `maxEdits`; ошибки форматируются `formatZodIssues` с путём и русскими типами); затем применимость — `countOccurrences(text, edit.input)` по **исходному** `text` должен дать ровно 1, а `input === replace` запрещён. Все нарушения возвращаются списком в `errors`.

### 4.7. Diff: применение правок

`applyReplaceEdits(text, edits)` применяет правки последовательно к изменяющемуся тексту, проверяя каждую через `countOccurrences`. Пустой `input` → `skipped` с причиной `invalid`; 0 вхождений → `not_found`; больше одного → `ambiguous`; иначе заменяется единственное вхождение. `inputPreview` ≤ 80 символов. Поскольку `checkResponse` проверял уникальность по исходному тексту, более поздняя правка после предыдущей может стать `not_found`/`ambiguous` — она пропускается в `skipped`, прогон не падает.

### 4.8. Finalize, статистика, хэш

`finalizeTranscript` — чистая сборка `FinalizationResult` (`outcome`, `textBefore`, `textAfter`, `llmDiff`, `promptVersion`, `stats`). `hashTranscript(text)` — SHA-256 hex от `textAfter` → `assistant_runs.content_hash`. `buildStats` даёт `PipelineStats` версии 1: `inputChars`, `outputChars`, `removedRatio`, `cleanup.changedRules`, `autofix: { passes, appliedRules }`, `validation`, при наличии LLM — `llm: { status, errorCode, model, attempts, repairUsed, errors (первые 5, ≤ 200 символов), promptName, promptVersion, editsReturned, applied, skipped }`. При `empty_text` блока `llm` нет. Всё пишется в `assistant_runs.pipeline_stats`.

### 4.9. Сохранение прогона и окно контекста

```ts
// server/src/features/voice-input/model/persist-run.ts
return getDb().transaction(async (tx) => {
  const [updated] = await tx
    .update(assistantRuns)
    .set({ status: "DONE", textBefore: input.textBefore, textAfter: input.textAfter,
      llmDiff: input.llmDiff, promptVersion: input.promptVersion, contentHash: input.contentHash,
      pipelineStats: input.pipelineStats, error: null, updatedAt: new Date() })
    .where(and(eq(assistantRuns.id, input.runId), eq(assistantRuns.status, "PROCESSING")))
    .returning({ createdAt: assistantRuns.createdAt });

  if (!updated) throw new Error("run_not_processing");

  await assistantContextRepository.insertInContext(tx, {
    assistantId: input.assistantId, runId: input.runId, text: input.textAfter,
  });
  const keepIds = await assistantContextRepository.listWindowIds(tx, input.assistantId, CONTEXT_WINDOW_LIMIT);
  await assistantContextRepository.archiveOutsideWindow(tx, input.assistantId, keepIds);

  return { createdAt: updated.createdAt };
});
```

Условие `status = 'PROCESSING'` делает переход в `DONE` однократным; если `updated` пуст — транзакция откатывается (`run_not_processing` → наверху `save_failed`). Репозиторий контекста принимает `DbExecutor` (транзакцию или `getDb()`), поэтому вставка и архивация идут в той же транзакции: запись получает `IN_CONTEXT`, `listWindowIds` берёт последние `CONTEXT_WINDOW_LIMIT = 20` по `createdAt DESC, id DESC`, `archiveOutsideWindow` переводит остальные `IN_CONTEXT` этого ассистента в `ARCHIVED`. Чистая `selectContextWindow` (`entities/assistant-context/model/window.ts`) реализует ту же сортировку поверх массива и покрыта тестом. Уникальный частичный индекс по `run_id` исключает второй контекст для одного прогона.

### 4.10. Адаптеры STT/LLM и `withRetry`

**`whisperStt`** (`integrations/stt/whisper-stt.ts`): Groq используется только для транскрибации. `GROQ_API_KEY` обязателен; URL Groq и модель `whisper-large-v3` берутся из общего реестра моделей и не переопределяются LLM-конфигом. `STT_LANGUAGE` = `ru`, `STT_TIMEOUT_MS` = 60 000. Запрос `POST https://api.groq.com/openai/v1/audio/transcriptions`, multipart с `file` (`audio.<ext>` по MIME), `model`, `language`, `response_format=json`. Не-2xx → `AdapterError("stt_http_error", { status })`; пустое тело/текст → `empty_stt_response` (retryable). Ответ — JSON `{ text }`, а если это не JSON — тело целиком. Обёрнуто в `withRetry`.

**`claudeHubLlm`** (`integrations/llm/openai-compatible-llm.ts`): LLM-вызовы идут только в ClaudeHub через `https://api.claudehub.fun/v1`; `CLAUDEHUB_API_KEY` обязателен, а профиль `transcriptStep` фиксирует модель `deepseek-v4.1-flash`. SSE-запрос `POST /chat/completions` отправляет `stream: true`, `temperature`, `max_tokens`, `reasoning_effort` и `response_format`. Единый `withRetry` оборачивает весь запрос с таймаутом TTFT 120 000 мс и idle timeout 60 000 мс. Адаптер собирает `delta.content`, `delta.reasoning`/`delta.reasoning_content`, модель и usage; если провайдер не вернул `usage.cost`, стоимость оценивается по цене за миллион токенов из конфига.

**`withRetry`** (`shared/lib/retry.ts`) — 3 попытки с паузой 1000 мс. Повторяются: `AdapterError` с `retryable` или статусом 408/429/5xx; сетевые коды (`ECONNRESET`, `ETIMEDOUT`, `ENOTFOUND`, `EAI_AGAIN`, `ECONNREFUSED`, `EPIPE`, `UND_ERR_*`, `ABORT_ERR`); `AbortError`/`TimeoutError`, `name` с «timeout», «fetch failed». `ConfigError` не повторяется. В лог пишутся только имя и код ошибки.

### 4.11. Схема БД, миграция, сид

Схема — `server/src/shared/db/schema/assistant.ts` и `prompts.ts`; миграция — `server/drizzle/0000_spooky_venus.sql` (`pnpm --dir server db:migrate`). Enum `assistant_run_status` (`PROCESSING | DONE | FAILED`) и `assistant_context_status` (`IN_CONTEXT | ARCHIVED`).

- `assistants`: `id`, `key` (unique), `name`, `prompt_version`, `tools` jsonb, timestamps. `prompts`: `id`, `name` (unique), `text`, `file_version`, timestamps — одна строка на имя.
- `assistant_runs`: `id`, `assistant_id` (FK, restrict), `prompt_version`, `status` (дефолт `PROCESSING`), `text_before`, `text_after`, `llm_diff` jsonb, `content_hash`, `error`, `pipeline_stats` jsonb, timestamps; индексы `(assistant_id, created_at DESC)` и `content_hash`.
- `assistant_context`: `id`, `assistant_id` (FK, cascade), `run_id` (FK → `assistant_runs.id`, `set null`), `text`, `status` (дефолт `IN_CONTEXT`), `created_at`; индекс `(assistant_id, status, created_at DESC)` и уникальный частичный индекс по `run_id WHERE run_id IS NOT NULL`.
- `assistant_costs`: одна JSONB-запись на `run_id`, с `assistant_id` и объектом `costs`, где ключ — этап (сейчас `transcriptStep`), а значение хранит provider/model, USD cost и токены. Запись создаётся в транзакции завершения запуска.

Сид (`shared/db/seed.ts`, `pnpm --dir server db:seed`) идемпотентен через `onConflictDoNothing`: ассистент `key = "main"` со списком `ASSISTANT_TOOLS` (19 инструментов — задел под основного агента) и промпты `assistant_main`, `transcript_cleanup` с `file_version = "1"`. `TRANSCRIPT_CLEANUP_PROMPT` задаёт контракт: только JSON `{"edits":[{"input":"...","replace":"..."}]}`, `input` — дословная уникальная подстрока, `replace: ""` — удаление; менять факты, имена, числа и переформулировать без необходимости запрещено. Существующие строки сид не перезаписывает — `file_version` поднимается вручную.

### 4.12. Фронтенд: запись, API-клиент, `/voice` и `/voice/review`

**`useVoiceRecorder`** (`src/features/voice-recording/model/use-voice-recorder.ts`) — статусы `idle | requesting | recording | paused | stopping`. `start()` проверяет `getUserMedia` и `MediaRecorder`, запрашивает микрофон и выбирает MIME (`audio/webm;codecs=opus` → `audio/ogg;codecs=opus` → `audio/mp4` → `audio/webm`). Запись идёт с `timeslice = 250 мс`; длительность — `accumulatedRef + (now - startedAt)`, поэтому пауза её не увеличивает; таймер раз в 250 мс обновляет `seconds` и на 5 минутах вызывает авто-стоп. `stop()` возвращает `Promise<VoiceRecordingResult | null>` (при авто-стопе результат уходит в `onAutoStop`), останавливает дорожки и возвращает `idle`. `togglePause()` — `pause()/resume()` с откатом при исключении; `cancel()` и unmount снимают обработчики и останавливают рекордер и поток. Ошибки микрофона (отказ, нет устройства, нет API, сбой запуска) переводятся в сообщения.

**API-клиент** (`src/features/voice-recording/lib/api.ts`): база — `NEXT_PUBLIC_API_URL` или `http://localhost:4000`. `submitVoiceRecording(blob, durationMs)` шлёт `FormData` с `audio` (`recording.<ext>`) и добавляет `durationMs`, если это положительное конечное число; `submitTextInput(text)` — JSON; `fetchRuns(50)` и `fetchRun(id)` разворачивают `{ runs }` / `{ run }`. `ApiError` (`code`, `status`) переводит коды в сообщения: `stt_failed` → «Не удалось распознать, попробуйте ещё раз», `empty_transcript`/`empty_text` → «Не удалось распознать речь», `run_not_found` → «Транскрипт не найден», 400 — сообщение сервера, `status = 0` — «Не удалось связаться с сервером…», 5xx — «Сервис временно недоступен».

**`/voice`** (`src/views/voice/ui/voice-page.tsx`): `SegmentedTabs` переключает «Голос» / «Текст» (во время загрузки заблокировано; уход с голосовой вкладки отменяет запись). `VoiceRecorder` получает `status`, `seconds`, ошибку и колбэки. После `stop()` или авто-стопа `handleRecording` ставит `busyStage = "uploading"`, через 2 с — `processing` («Распознаём…» / «Обрабатываем…»); `submitVoiceRecording` успешно → `router.push("/voice/review?runId=<id>")`, ошибка → `idle` и `ApiError.message`. Текстовая вкладка проверяет непустоту и лимит 10 000 символов и ведёт туда же.

**`/voice/review`**: `app/voice/review/page.tsx` (Next 16: `await searchParams`) передаёт `runId` во view. View вызывает `fetchRuns(50)`, затем `fetchRun(runId)`; при `run_not_found` или другой ошибке остаётся последний из истории, при недоступности истории — «История пока недоступна». Текст показывается карточкой с датой и `whitespace-pre-wrap`, ниже — история со ссылками `?runId=<id>` (`aria-current="page"` у активной строки). В выборку попадают только `DONE`-прогоны. `features/voice-recording/index.ts` реэкспортирует компоненты, хук, API и типы.

## 5. Потоки данных

**Голосовой ввод**

```text
stop / авто-стоп (5:00) → completeStop() → Blob + durationMs
    ↓ VoicePage.handleRecording() → submitVoiceRecording()
POST /api/voice/transcriptions (multipart: audio, durationMs)
    ↓ voice.routes → validateAudioMeta (невалидно → 400 invalid_audio, прогона нет)
acceptVoiceInput
    ├── getMainAssistantOrThrow() → assistants.key = "main" (503 при сбое/отсутствии)
    ├── createProcessingRunOrThrow() → assistant_runs(PROCESSING)
    ├── whisperStt.transcribeAudio() → withRetry → POST Groq /audio/transcriptions (whisper-large-v3)
    │     → rawText; исключение → failRun(stt_failed) → 502
    ├── !hasLetters(rawText) → failRun(empty_transcript, textBefore) → 422
    └── finalizeAndPersist()
          ├── runFinalization: runCleanup → runAutofix (≤ 3) → V16? → empty_text
          │     → prompt "transcript_cleanup" (нет → prompt_not_configured → 500)
          │     → runLlmCleanup (checkResponse ⇄ repair, ≤ 3) → applyReplaceEdits → hasLetters
          │     → textAfter + buildStats
          ├── persistRun(): транзакция DONE + assistant_context(IN_CONTEXT) + окно 20 → ARCHIVED
          └── AcceptedRun { id, text, createdAt }
    ↓ 200 { id, text, createdAt } → /voice/review?runId=<id>
```

**Текстовый ввод и просмотр**

```text
VoicePage (вкладка «Текст») → submitTextInput(text)
    ↓ POST /api/assistant/text-inputs { text }
acceptTextInput: validateTextInput (400 invalid_text) → ассистент → PROCESSING-прогон
    → finalizeAndPersist (тот же конвейер, без STT) → 200 → /voice/review?runId=<id>

/voice/review?runId=… → VoiceReviewPage
    ├── fetchRuns(50) → GET /api/assistant/runs?limit=50 → listDoneRuns
    │     (assistant_runs WHERE assistant_id=main AND status='DONE' ORDER BY created_at DESC, id DESC)
    └── fetchRun(runId) → GET /api/assistant/runs/:id → getDoneRun (UUID-проверка, только DONE)
    ↓ карточка выбранного текста + список истории; сбои → пустые состояния
```

## 6. Граничные случаи и обработка ошибок

|Ситуация|Поведение|Результат|
|---|---|---|
|Нет `audio`, неподдерживаемый MIME, > 20 МБ, `durationMs` ≤ 0 / > 5 мин / не число|`voice.routes` + `validateAudioMeta`; `FST_REQ_FILE_TOO_LARGE` → `invalid_audio`|400, прогон не создан|
|Текст пустой, без букв или > 10 000 символов|`validateTextInput`|400 `invalid_text`, прогон не создан|
|Нет БД или ассистента `main`|`getMainAssistantOrThrow` / `createProcessingRunOrThrow`|503; прогон не создан|
|STT упал после 3 попыток или вернул текст без букв|`failRun(stt_failed)` без `text_before` / `failRun(empty_transcript, textBefore)`|502 / 422, run `FAILED`|
|Cleaner/autofix оставили текст без букв (V16)|`outcome: "empty_text"`, LLM не вызывается|422 `empty_text`, run `FAILED` с `textBefore` и `pipelineStats`|
|Промпт `transcript_cleanup` не найден|`TranscriptPipelineError` → `failRun(prompt_not_configured)`|500, run `FAILED`|
|LLM недоступен, 3 невалидных ответа или правки опустошили текст|`reverted` (`llm_unavailable` / `llm_invalid_response` / `llm_emptied_text`), `textAfter = autofix.text`; `llm_diff` сохраняется только в последнем случае|200, run `DONE`|
|Часть правок LLM неприменима|`applyReplaceEdits` пропускает с `not_found` / `ambiguous`|200; пропуски в `pipeline_stats.llm.skipped`|
|Сбой транзакции сохранения, повторное сохранение (статус уже не `PROCESSING`) или сбой `safeFailRun`|Исключение → `safeFailRun(save_failed)`; ошибка самой `safeFailRun` глушится|500; транзакция откатана, исходный ответ не подменяется|
|`GET /api/assistant/runs` с некорректным `limit`; `/:id` с невалидным UUID или не `DONE`|`limit < 1`/не число → `invalid_limit`, `> 200` обрезается; `UUID_REGEX` → 404 без запроса в БД|400 / 200; 404 `run_not_found`|
|`/voice/review?runId=X` не найден; сервер недоступен|`fetchRun` → остаётся последний из истории; `fetchRuns` упал → `unavailable`|Последний транскрипт / «История пока недоступна»|
|Микрофон: отказ, нет устройства, нет API, исключение `pause()/resume()`|Хук ставит `error` и возвращает `idle` либо откатывает состояние паузы|Сообщение под карточкой, можно повторить/продолжить|
|Запись дольше 5 минут; уход со страницы; ошибка загрузки после записи|Авто-стоп → `onAutoStop`; `cancel()`/cleanup останавливают рекордер и дорожки; `busyStage` → `idle`, `voiceError = ApiError.message`|Автоотправка / микрофон освобождён / можно записать заново|

Длительность аудио и модель STT в БД не хранятся, аудио не сохраняется; в логах сервера нет текста транскрипта, аудио и ключей.
