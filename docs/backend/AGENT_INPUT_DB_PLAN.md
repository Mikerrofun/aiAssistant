# План реализации среза 1: голос/текст → очищенный транскрипт → БД

Статус: **черновик на согласование**, реализация не начата.
Опирается на `docs/MainPlan.md` и `docs/frontend/FRONTEND.md`.

## 0. Контекст проекта: что изучить до начала

Ниже — реальные файлы и правила репозитория, на которые опирается план. Исполнитель читает их до написания кода; архитектура заново не придумывается.

- `AGENTS.md` — обязательное правило: перед кодом Next.js читать релевантные разделы `node_modules/next/dist/docs/`. Проект на Next 16: в серверных страницах `searchParams` — это Promise (его нужно `await`), route handlers живут в `src/app/api/**/route.ts`.
- `docs/MainPlan.md`:
  - §3.3 — целевая структура `src/server/{modules,integrations,jobs,db,lib}` и `src/config`; `app/` только маршрутизация, бизнес-логика в `server/modules`, адаптеры внешних API в `server/integrations`, доступ к БД через репозитории Drizzle; зависимости направлены внутрь (UI не импортирует сервер, домен не импортирует React).
  - §3.4 — поток `Transport → Use case → Domain rules + validation → Repository → PostgreSQL/external`.
  - §5.2–5.3 — общий pipeline входящего сообщения и список из 19 намерений (`task.create` … `clarification`, `unknown`) для `assistants.tools`.
- `docs/frontend/FRONTEND.md` — фактическая FSD-структура Mini App, ui-кит, устройство `voice-recording`, `voice-draft-review`, стора `useTaskStore` и моков. Описывает текущее (демо-моковое) состояние, которое этот срез заменяет.
- `src/features/voice-recording/**` — текущая заглушка рекордера:
  - `model/use-voice-recorder.ts` — только таймер и пауза, начальный статус `"recording"`, микрофон не используется;
  - `model/types.ts` — `RecorderStatus = "recording" | "paused"`, `WaveformTone`;
  - `ui/voice-recorder.tsx` (`{ onStop, onCancel }`), `recorder-card.tsx`, `recorder-controls.tsx`, `recorder-status-badge.tsx`, `recorder-timer.tsx`, `waveform.tsx` (`Waveform` — чисто визуальный, оставляем);
  - `index.ts` — публичные экспорты фичи.
- `src/views/voice/ui/voice-page.tsx` — сейчас вызывает `useTaskStore.resetVoiceDraft()` и на «Стоп» делает `router.push("/voice/review")`; `src/views/voice-review/ui/voice-review-page.tsx` рендерит `VoiceDraftReview`; `src/app/voice/page.tsx` и `src/app/voice/review/page.tsx` — тонкие обёртки маршрутов.
- `src/features/voice-draft-review/**` — старый сценарий черновиков задач (`useVoiceDraftReview` читает `voiceDraft` из стора и вызывает `confirmVoiceDraft`). В срез не входит, удаляется.
- `src/entities/task/model/store.ts` и `src/entities/task/model/types.ts` — `voiceDraft`, `voiceRecordingSeconds`, `resetVoiceDraft`, `updateVoiceDraft`, `confirmVoiceDraft`, тип `VoiceDraftTask`. Потребители: `features/voice-draft-review`, `views/voice`, `src/mock/install.ts`. После удаления проверить `rg "voiceDraft|installMockData|@/mock"`.
- `src/widgets/app-shell/ui/app-shell.tsx` — единственное место вызова `installMockData()` (импорт `@/mock` и вызов на верхнем уровне модуля). Моки: `src/mock/**`, `public/mock/**`.
- `src/shared/ui/*` — готовые `Card`, `Button`, `InfoNote`, `PageHeading`, `EmptyState`, `SegmentedTabs`, `Field` и др. Новый UI-кит не создавать. `src/shared/lib/date.ts` — `formatDateTime(iso)` (ru-RU, `TIME_ZONE`) для дат в истории. `src/shared/config/navigation.ts` уже скрывает `BottomNav` на `/voice*` и задаёт возврат `/voice/review → /voice`.
- `next.config.ts` — `Permissions-Policy` уже разрешает `microphone=(self)`; CSP-заголовков нет.
- `package.json`, `tsconfig.json`, `pnpm-lock.yaml` — пакетный менеджер pnpm 10; alias `@/*` → `src/*`, TypeScript strict.
- Серверного кода в `src/server` и `src/config` ещё нет. БД к проекту не подключена: в `.env.development.local` только `NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL` и `VERCEL_OIDC_TOKEN`; `DATABASE_URL` и `GROQ_API_KEY` в воркспейсе отсутствуют. Поэтому клиент БД и чтение env должны быть ленивыми (см. §4.3), а страницы Mini App без БД не должны падать.
- Перед кодом LLM-этапа загрузить skill `ai-sdk` и сверить актуальный API AI SDK и актуальный id маленькой модели в каталоге Vercel AI Gateway. Не брать id модели из памяти.

## 1. Цель и границы среза

Срез — только «приёмка» входа: получить голос (или текст), довести его до чистого итогового текста, сохранить и показать. Разбор текста агентом (задачи, проекты, предложения, подтверждения) — следующий этап.

```text
/voice (Mini App)
  ├─ голос ──► POST /api/voice/transcriptions ──► Groq Whisper (whisper-large-v3) ──► text_before
  └─ текст ──► POST /api/assistant/text-inputs ─────────────────────────────────────► text_before
                                                                                           │
          ┌────────────────────────────────────────────────────────────────────────────────┘
          ▼
  Finalization pipeline (без LLM для мусора → LLM для точечных правок)
    1. Cleanup    — детерминированные правила чистки
    2. Autofix    — цикл Validate → точечная починка (≤ 3 проходов)
    3. Validate   — критерии V1–V20, V22 (отчёт)
    4. LLM        — маленькая модель возвращает список правок { input, replace }
    5. Apply diff — точные строковые замены → text_after
          │
          ├─► assistant_runs: PROCESSING → DONE | FAILED (text_before, text_after, llm_diff,
          │                   prompt_version, content_hash, error, pipeline_stats)
          └─► assistant_context: строка с text_after (IN_CONTEXT), окно всегда ≤ 20 последних
                                                                                           │
          ┌────────────────────────────────────────────────────────────────────────────────┘
          ▼
  /voice/review — итоговый текст + история DONE-записей из БД
```

### В срезе

- Drizzle-схема и первая миграция: `assistants`, `prompts`, `assistant_runs`, `assistant_context`.
- Идемпотентный сид: ассистент `main` и два промпта (`transcript_cleanup`, `assistant_main`).
- Пайплайн финализации: Cleanup → Autofix (Validate ⇄ починка) → LLM (правки `input`/`replace`) → применение диффа.
- Серверный приём голоса: Groq Whisper → пайплайн → запись run + контекст; и текста: тот же пайплайн без Whisper.
- Реальная запись голоса в Mini App (`MediaRecorder`), загрузка, состояние обработки, экран результата и история транскриптов из БД.
- Удаление моков (`src/mock`, `public/mock`), старого `voice-draft-review` и `voiceDraft`-полей в сторе задач.

### Не в срезе

- Telegram-бот, webhook, проверка `initData` и allowlist (этап 2 по MainPlan). Авторизации у route handlers в срезе нет.
- Основной агент: разбор текста, инструменты, proposals, подтверждения, задачи/проекты. Поля `assistants.tools` и `assistants.prompt_version` — задел, в срезе не вызываются.
- Доменные таблицы tasks / projects / marketing / audit и т. д.
- Хранение аудио (на диске или в БД), сегменты и таймкоды расшифровки.
- История версий промптов (в `prompts` одна строка на имя; см. §2).
- UI редактирования промптов и ручное редактирование транскриптов.
- Cron-очистка контекста: окно ограничивается 20 записями при каждой вставке.
- Хранение источника/канала (`source`, `channel`), длительности, модели STT — по согласованию не пишем.

## 2. Модель данных и смысл сущностей

- **assistant** — единственный пока ассистент (`key = "main"`). Владелец прогонов и контекста; к нему через `assistant_id` привязаны `assistant_runs` и `assistant_context`.
- **prompt** — текст промпта. Имя (`name`) уникально и является машинным идентификатором промпта. Версия — строка `file_version` (`"1"`, `"2"`, …), меняется вручную/сидом при изменении текста; старые версии текста не хранятся.
- **run** — одна попытка превратить вход в итоговый текст: `PROCESSING → DONE | FAILED`. Несгораемая история; удаления/soft delete нет.
- **llm_diff** — список правок `{ input, replace }`, который вернула маленькая модель (хранится в run, чтобы можно было посмотреть).
- **context** — кратковременное окно для будущего агента: строки с итоговым текстом; в `IN_CONTEXT` всегда ≤ 20 последних, всё остальное `ARCHIVED`; строки не удаляются.

## 3. Схема БД

PostgreSQL 13+ (нужен `gen_random_uuid()`). Все временные метки — `timestamptz`, UTC. PK — `uuid` (`default gen_random_uuid()`), имена таблиц и колонок в БД — snake_case, поля Drizzle — camelCase. Драйвер — `pg` (`drizzle-orm/node-postgres`), миграции — `drizzle-kit generate` + `migrate`, схема — `src/server/db/schema/**`.

### Обзор

| Таблица | Назначение | Связи |
|---|---|---|
| `assistants` | ассистент-владелец прогонов и контекста | 1 → N `assistant_runs`, 1 → N `assistant_context` |
| `prompts` | тексты промптов (очистка, будущий основной промпт и т. д.) | без FK; на `name` + `file_version` ссылаются строковые поля |
| `assistant_runs` | история входов → итоговых транскриптов | `assistant_id` NOT NULL FK → `assistants.id` |
| `assistant_context` | окно контекста (≤ 20 `IN_CONTEXT` на ассистента) | `assistant_id` NOT NULL FK; `run_id` NULL FK → `assistant_runs.id` |

### `assistants`

| Поле (БД / код) | Тип | Ограничения | Комментарий |
|---|---|---|---|
| `id` | uuid | PK, default random | |
| `key` | text | NOT NULL, UNIQUE | стабильный машинный ключ; сидируется `"main"` |
| `name` | text | NOT NULL | человекочитаемое название, например «AI-ассистент» |
| `prompt_version` / `promptVersion` | text | NOT NULL, default `'1'` | версия основного промпта ассистента (соответствует `prompts.file_version` записи `assistant_main`); в срезе не используется |
| `tools` | jsonb | NOT NULL, default `'[]'` | список инструментов/намерений: массив `{ name, description }` по §5.3 MainPlan (19 значений: `task.create`, `task.update`, `task.complete`, `task.cancel`, `task.delete`, `project.create`, `project.add_information`, `project.update_information`, `project.search`, `project.archive`, `project.restore`, `file.attach`, `marketing.idea_input`, `marketing.source_input`, `marketing.generate`, `marketing.revise`, `marketing.image_regenerate`, `clarification`, `unknown`; описания — краткие русские формулировки из MainPlan) |
| `created_at` / `createdAt` | timestamptz | NOT NULL, default now() | |
| `updated_at` / `updatedAt` | timestamptz | NOT NULL, default now() | |

В срезе — одна строка `key = 'main'`. `user_id` нет: приложение однопользовательское до этапа авторизации.

### `prompts`

| Поле | Тип | Ограничения | Комментарий |
|---|---|---|---|
| `id` | uuid | PK, default random | как и во всех таблицах среза (во фрагменте из другого проекта был `cuid`, здесь не смешиваем типы PK) |
| `name` | text | NOT NULL, UNIQUE | машинное имя промпта; оно же идентификатор: `transcript_cleanup`, `assistant_main` |
| `text` | text | NOT NULL | текст промпта |
| `file_version` / `fileVersion` | text | NOT NULL, default `'1'` | строковая версия; при изменении текста промпта её поднимают вручную/скриптом |
| `created_at`, `updated_at` | timestamptz | NOT NULL, default now() | |

Отдельной таблицы версий нет: одна строка на имя промпта. История текстов промптов не ведётся; в run фиксируется только строка версии, с которой обработан вход.

### `assistant_runs`

Enum `assistant_run_status`: `PROCESSING | DONE | FAILED`.

| Поле | Тип | Ограничения | Комментарий |
|---|---|---|---|
| `id` | uuid | PK, default random | |
| `assistant_id` | uuid | NOT NULL, FK → `assistants.id`, ON DELETE RESTRICT | владелец прогона |
| `prompt_version` | text | NULL | `file_version` промпта `transcript_cleanup`, которым выполнен LLM-этап; NULL, если до LLM не дошли или LLM не вызывался |
| `status` | enum | NOT NULL, default `'PROCESSING'` | `PROCESSING → DONE` или `PROCESSING → FAILED`; обратных переходов нет |
| `text_before` | text | NULL | начальный текст «как вошёл»: результат Whisper либо отправленный текст; NULL, если Whisper не дал текста |
| `text_after` | text | NULL | итоговый текст; заполняется только у `DONE` |
| `llm_diff` | jsonb | NULL | массив `{ input, replace }` от маленькой модели как есть (и применённые, и пропущенные правки); NULL, если модель не вернула валидный список |
| `content_hash` | text | NULL | `sha256(text_after)` в hex; только у `DONE` |
| `error` | text | NULL | короткий безопасный код/сообщение причины у `FAILED` (без стеков, ответов провайдера и секретов) |
| `pipeline_stats` | jsonb | NULL | сводка этапов пайплайна (структура — §5.6); может быть и у `FAILED`, если пайплайн уже начался |
| `created_at` / `createdAt` | timestamptz | NOT NULL, default now() | |
| `updated_at` / `updatedAt` | timestamptz | NOT NULL, default now() | |

Индексы: `(assistant_id, created_at DESC)`, `(content_hash)`. Полей `source`, `channel`, `duration_ms`, `stt_model`, `cleanup_model`, `deleted_at` нет.

### `assistant_context`

Enum `assistant_context_status`: `IN_CONTEXT | ARCHIVED`.

| Поле | Тип | Ограничения | Комментарий |
|---|---|---|---|
| `id` | uuid | PK, default random | |
| `assistant_id` | uuid | NOT NULL, FK → `assistants.id`, ON DELETE CASCADE | чей контекст |
| `run_id` | uuid | NULL, FK → `assistant_runs.id`, ON DELETE SET NULL | откуда пришёл текст; может отсутствовать (ручные/будущие записи) |
| `text` | text | NOT NULL | итоговый текст (`text_after`) на момент сохранения |
| `status` | enum | NOT NULL, default `'IN_CONTEXT'` | `IN_CONTEXT` — попадает в окно будущего агента; `ARCHIVED` — хранится, но в окно не входит |
| `created_at` / `createdAt` | timestamptz | NOT NULL, default now() | |

Индексы: `(assistant_id, status, created_at DESC)`, partial unique по `run_id WHERE run_id IS NOT NULL` (защита от дубля контекста при повторном завершении run).

### Инварианты

- `DONE`-run всегда имеет `text_before` (непустой), `text_after`, `content_hash`; при `FAILED` — `error` и пустые `text_after`/`content_hash`.
- Завершение run (`DONE`) и вставка строки контекста выполняются в одной транзакции.
- В `IN_CONTEXT` у ассистента всегда не больше 20 записей; «лишние» переводятся в `ARCHIVED`, не удаляются. Выборка окна для агента: `WHERE assistant_id = ? AND status = 'IN_CONTEXT' ORDER BY created_at DESC, id DESC LIMIT 20` (для агента отдавать в хронологическом порядке — oldest → newest).
- В контекст попадают только `DONE`-run; `FAILED` и пустые тексты — никогда.
- Строка `assistant_context` создаётся ровно одна на run (`run_id` уникален среди непустых).

### Сид (`src/server/db/seed.ts`, `pnpm db:seed`)

Идемпотентно: `INSERT … ON CONFLICT (key) DO NOTHING` для ассистента и `ON CONFLICT (name) DO NOTHING` для промптов — не затирает локальные правки текста и версий.

1. Ассистент: `key = 'main'`, `name = 'AI-ассистент'`, `prompt_version = '1'`, `tools` = 19 намерений из MainPlan §5.3.
2. Промпт `assistant_main`, `file_version = '1'`: короткий текст-заготовка основного промпта ассистента (например, «Ты — AI-ассистент. Разбираешь входящий текст на задачи, проекты и другие действия по инструментам ассистента.»). В срезе не вызывается.
3. Промпт `transcript_cleanup`, `file_version = '1'`: рабочий промпт LLM-этапа (черновик):

```text
Ты — редактор расшифровки голоса на русском языке. На вход приходит текст после детерминированной очистки. Твоя задача — вернуть список точечных правок, а не новый текст.

Что исправлять:
- оставшиеся знаки препинания, запятые, заглавные буквы;
- очевидные ошибки распознавания речи по контексту;
- оставшиеся слова-паразиты, повторы и обрывки, если они не несут смысла.

Чего не делать:
- не пересказывать, не сокращать и не дополнять смысл;
- не менять факты: имена, названия, числа, даты, сроки;
- не переформулировать фразы пользователя без необходимости.

Формат ответа — строго JSON без пояснений:
{"edits":[{"input":"точная подстрока из исходного текста","replace":"на что её заменить"}]}

Правила для edits:
- input — дословная подстрока исходного текста без изменений, достаточно 2–8 слов, чтобы она встречалась в тексте ровно один раз;
- replace — новая формулировка; пустая строка "" означает удаление фрагмента;
- правки применяются по порядку к тексту; не ссылайся на изменения из других правок;
- не возвращай правку, если фрагмент менять не нужно;
- если менять нечего — верни {"edits":[]}.
```

## 4. Архитектура, файлы и границы

### 4.1. Слои

- `src/app/api/**` — только транспорт: разбор запроса, проверка лимитов/формата по конфигу, вызов use case, маппинг ошибок в HTTP-статус. Без SQL и без пайплайна.
- `src/server/modules/assistant/**` — сценарии приёма, пайплайн финализации, чистые функции правил/валидации/применения диффа.
- `src/server/integrations/ai/**` — адаптеры Groq Whisper и вызова LLM через AI Gateway; домен не знает их деталей.
- `src/server/db/**` — Drizzle-схема, клиент, репозитории, сид. SQL только здесь.
- `src/config/env.ts` — ленивое чтение и проверка серверных env.
- `src/server/modules/assistant/config.ts`, `src/server/modules/assistant/transcript/config.ts`, `src/server/integrations/ai/config.ts` — константы и лимиты, отдельно от логики.
- Клиентский Mini App (`features`, `views`, `shared/ui`) не импортирует `src/server/**` и `src/config/env.ts`; общение с сервером — только через `fetch` к `/api/*`. Серверный код не импортирует React.

### 4.2. Новые и изменяемые файлы

Новые серверные файлы:

- `src/config/env.ts` — `getDatabaseUrl()`, `getGroqApiKey()` (бросают типизированную ошибку конфигурации, если переменной нет). Ничего не валидируется на этапе импорта модуля.
- `src/server/modules/assistant/config.ts` — `MAIN_ASSISTANT_KEY = 'main'`, `PROMPT_NAMES = { transcriptCleanup: 'transcript_cleanup', assistantMain: 'assistant_main' }`, `CONTEXT_WINDOW_SIZE = 20`, лимиты входа: `MAX_AUDIO_BYTES = 20 * 1024 * 1024`, `MAX_AUDIO_DURATION_MS = 5 * 60_000`, `MAX_TEXT_LENGTH = 10_000`, список допустимых MIME аудио.
- `src/server/modules/assistant/transcript/config.ts` — `AUTOFIX_MAX_PASSES = 3`, `MAX_REMOVED_RATIO = 0.4`, `MIN_CYRILLIC_SHARE = 0.5`, `JOIN_HARD_WRAPS = false`, `LLM_MODEL` (id маленькой модели Gateway, выбирается при реализации по каталогу), `LLM_TIMEOUT_MS = 20_000`, `LLM_MAX_ATTEMPTS = 2`, `LLM_MAX_EDITS = 200`, `LLM_MAX_EDIT_LENGTH = 2000`.
- `src/server/integrations/ai/config.ts` — `GROQ_STT_MODEL = 'whisper-large-v3'`, `GROQ_STT_TIMEOUT_MS = 60_000`, `GROQ_STT_MAX_ATTEMPTS = 2`, базовый URL Groq.
- `src/server/db/index.ts` — `getDb()`: ленивый singleton `pg.Pool` + `drizzle(pool, { schema })`; без `DATABASE_URL` бросает `ConfigError` (не падает при импорте/сборке). Pool кешируется на `globalThis` для dev-HMR.
- `src/server/db/schema/prompts.ts` — `prompts`.
- `src/server/db/schema/assistant.ts` — enum'ы, `assistants`, `assistant_runs`, `assistant_context`.
- `src/server/db/schema/index.ts` — реэкспорт.
- `src/server/db/repositories/assistants.ts` — `getAssistantByKey(key)`, `ensureSeedAssistant(...)`.
- `src/server/db/repositories/prompts.ts` — `getPromptByName(name)`, `upsertSeedPrompt(...)`.
- `src/server/db/repositories/assistant-runs.ts` — `createProcessingRun(assistantId)`, `completeRunWithContext(...)`, `failRun(id, patch)`, `getRunById(id)`, `getLatestDoneRun(assistantId)`, `listDoneRuns(assistantId, limit)`.
- `src/server/db/repositories/assistant-context.ts` — `listContextWindow(assistantId)` и низкоуровневые вставка/архивация, принимающие транзакцию `tx`.
- `src/server/db/seed.ts` — идемпотентный сид ассистента и промптов.
- `src/server/integrations/ai/groq-stt.ts` — `transcribeAudio({ audio, mimeType })`: `fetch` к Groq `/audio/transcriptions` (`FormData`, модель/язык `ru` из конфига, `response_format=json`), таймаут, один повтор на сетевой сбой/429/5xx; аудио не пишется на диск.
- `src/server/integrations/ai/gateway-cleanup-model.ts` — вызов маленькой модели через AI SDK + Vercel AI Gateway (`LLM_MODEL` из конфига), system = текст промпта, user = подготовленный текст; возвращает сырой текст ответа и метаданные (модель, usage при наличии).
- `src/server/modules/assistant/transcript/types.ts` — все типы этапов: `CleanupRule`, `CleanupResult`, `ValidationCriterion`, `ValidationViolation`, `ValidationReport`, `AutofixResult`, `LlmEdit`, `ApplyDiffResult`, `PipelineStats`, `FinalizeTranscriptResult`, `TranscriptPipelineError`.
- `src/server/modules/assistant/transcript/cleanup/mechanical.ts`, `file-artifacts.ts`, `defects.ts`, `speech.ts` — правила по группам (см. §5.2).
- `src/server/modules/assistant/transcript/cleanup/speech-fillers.ts` — словари паразитов (единственный источник и для cleanup, и для validate).
- `src/server/modules/assistant/transcript/cleanup/rules.ts` — реестр `CLEANUP_RULES` в строгом порядке применения и доступ по id.
- `src/server/modules/assistant/transcript/cleanup/helpers.ts` — `isProtectedToken` (URL, e-mail, домены), токенизация, работа с пунктуацией.
- `src/server/modules/assistant/transcript/cleanup/index.ts` — `runCleanup(text)`.
- `src/server/modules/assistant/transcript/validate.ts` — критерии V1–V20, V22 и `validate(text, { sourceLength })`.
- `src/server/modules/assistant/transcript/autofix.ts` — `runAutofix(text, sourceLength)` и карта `CRITERION_RULES`.
- `src/server/modules/assistant/transcript/apply-diff.ts` — `applyReplaceEdits(text, edits)` (чистая функция).
- `src/server/modules/assistant/transcript/llm-cleanup.ts` — запрос к LLM, парсинг/валидация ответа (Zod), ретраи, фолбэк.
- `src/server/modules/assistant/transcript/pipeline.ts` — `finalizeTranscript(rawText, deps)`; зависимости (загрузка промпта, вызов LLM) передаются параметрами для тестируемости.
- `src/server/modules/assistant/accept-voice-input.ts` — `acceptVoiceInput({ audio, mimeType, durationMs })`.
- `src/server/modules/assistant/accept-text-input.ts` — `acceptTextInput({ text })`.
- `src/server/modules/assistant/finalize-run.ts` — общий шаг для голоса и текста: финализация → хэш → `completeRunWithContext`, с обработкой ошибок и `failRun`.
- `src/server/modules/assistant/index.ts` — публичные экспорты модуля (use cases, типы ошибок).
- `src/app/api/voice/transcriptions/route.ts` — `POST`, `export const runtime = "nodejs"`.
- `src/app/api/assistant/text-inputs/route.ts` — `POST`, `export const runtime = "nodejs"`.
- `drizzle.config.ts` (`dialect: "postgresql"`, `schema: "./src/server/db/schema/index.ts"`, `out: "./drizzle"`, `dbCredentials.url = process.env.DATABASE_URL`), папка `drizzle/` с миграцией (коммитится).
- `.env.example` — `DATABASE_URL`, `GROQ_API_KEY`, закомментированный `AI_GATEWAY_API_KEY` (нужен только при локальном вызове Gateway вне v0/Vercel).

Изменяемые файлы:

- `package.json`: dependencies — `drizzle-orm`, `pg`, `ai`, `zod`; devDependencies — `drizzle-kit`, `@types/pg`, `tsx`, `dotenv`, `vitest`; scripts — `db:generate`, `db:migrate`, `db:seed`, `db:studio`, `test`. Лок-файл — `pnpm-lock.yaml`.
- `src/features/voice-recording/model/types.ts` — новый `RecorderStatus = "idle" | "requesting" | "recording" | "paused" | "stopping" | "uploading" | "processing" | "error"`, тип результата записи `{ blob: Blob; durationMs: number; mimeType: string }`, тип ошибки API. Проверить потребителей `RecorderStatus` (`rg "RecorderStatus" src/features/voice-recording`): `RecorderStatusBadge`, `RecorderTimer` и др.
- `src/features/voice-recording/model/use-voice-recorder.ts` — реальный `MediaRecorder`.
- `src/features/voice-recording/ui/voice-recorder.tsx`, `recorder-card.tsx`, `recorder-controls.tsx`, `recorder-status-badge.tsx` (и `recorder-timer.tsx` при необходимости) — состояния `idle/requesting/recording/paused/processing/error`, кнопка «Начать запись», существующие «Пауза/Продолжить», «Остановить запись», «Отменить запись». `Waveform` не менять.
- `src/features/voice-recording/lib/api.ts` — `submitVoiceRecording(blob, durationMs)`, `submitTextInput(text)`: `fetch` к API, разбор `{ id, text, createdAt }` или `{ error: { code, message } }`, типизированные ошибки.
- `src/features/voice-recording/index.ts` — экспорты.
- `src/views/voice/ui/voice-page.tsx` — оркестрация: переключатель «Голос / Текст», запись/загрузка/ошибки, переход на `/voice/review?runId=<id>`.
- `src/views/voice-review/ui/voice-review-page.tsx` — серверный компонент истории и выбранного транскрипта (вход — `runId?: string`).
- `src/app/voice/review/page.tsx` — серверная обёртка: `const { runId } = await searchParams` (Next 16), передаёт `runId` во view. `src/app/voice/page.tsx` остаётся обёрткой.
- `src/widgets/app-shell/ui/app-shell.tsx` — удалить импорт `@/mock` и вызов `installMockData()`.
- `src/entities/task/model/types.ts`, `src/entities/task/model/store.ts` — удалить `VoiceDraftTask`, `voiceDraft`, `voiceRecordingSeconds`, `resetVoiceDraft`, `updateVoiceDraft`, `confirmVoiceDraft`.

Удаляемые файлы/папки: `src/features/voice-draft-review/**`, `src/mock/**`, `public/mock/**`.

### 4.3. Требования к организации кода

- Типы этапов и контракты — в `transcript/types.ts`; константы/лимиты — в `config.ts` и `env.ts`; никаких «магических» чисел в правилах и сценариях.
- Чистые функции (`runCleanup`, `validate`, `runAutofix`, `applyReplaceEdits`, отбор id для архивации контекста) отделены от адаптеров и БД — их можно тестировать без сети и БД. `finalizeTranscript` принимает зависимости параметрами.
- Репозитории — только доступ к данным (Drizzle, параметризованные запросы), без HTTP и без расчёта пайплайна. Use case не формирует HTTP-ответ напрямую.
- Комментарии — только в неочевидных местах: почему правка диффа применяется лишь при единственном вхождении, почему защищены URL/e-mail, почему `JOIN_HARD_WRAPS` выключен для диктовки, почему ошибка LLM не переводит run в `FAILED`. Не комментировать очевидные шаги.
- Если `DATABASE_URL` не задан, `next build`/preview не должны падать: импорт схемы и клиента БД не требует env. Страницы `/voice/review` перехватывают ошибку конфигурации/БД и показывают пустое состояние с пояснением; API отвечают 503.
- Не дублировать существующие `formatDateTime`/`formatTime`, `cn`, UI-примитивы и навигационные хелперы.

## 5. Пайплайн финализации текста

Модуль: `src/server/modules/assistant/transcript/`. Вход — `rawText` (`text_before`), неизменяемая строка. Выход `finalizeTranscript` → `{ textAfter, llmDiff, promptVersion, stats }`. Промежуточный текст между этапами не сохраняется в БД, только итог и `pipeline_stats`.

### 5.1. Порядок этапов

1. `cleanup = runCleanup(rawText)` — детерминированные правила в фиксированном порядке: mechanical → file-artifacts → defects → speech → финальная нормализация пробелов (`m-whitespace`, `m-blank-lines` повторно — правила идемпотентны). Возвращает `{ text, changedRules: [{ id, charsDelta }] }`.
2. `autofix = runAutofix(cleanup.text, rawText.length)` — цикл Validate → починка (≤ 3 проходов), см. §5.4. Возвращает `{ text, passes, appliedRules, validation }`.
3. Если в `autofix.validation` осталось нарушение V16 (нет букв) — LLM не вызывается: результат `{ textAfter: autofix.text, llmDiff: null, promptVersion: null, stats }`, а use case завершает run как `FAILED` с `error = "empty_text"` (см. §6.1).
4. Загрузка промпта `getPromptByName("transcript_cleanup")`. Нет промпта → `TranscriptPipelineError("prompt_not_configured")` (это ошибка конфигурации, фолбэка нет).
5. `llm = runLlmCleanup({ text: autofix.text, prompt, config })` — модель возвращает правки; ошибки/мусор не роняют пайплайн, а переводят LLM в `reverted` (см. §5.5).
6. Если LLM вернул валидный список правок: `applied = applyReplaceEdits(autofix.text, edits)`; итоговый текст `textAfter`. Если после применения пусто/нет букв — откат к `autofix.text`, LLM статус `reverted` (`llm_emptied_text`). Если LLM не дал валидного списка — `textAfter = autofix.text`, `llmDiff = null`.
7. Сборка `stats`: `inputChars = rawText.length`, `outputChars = textAfter.length`, `removedRatio = inputChars ? 1 - outputChars / inputChars : 0`, `validation` = отчёт после autofix, `llm` — статусы/счётчики. Контроль финального текста после LLM валидатором не запускается: LLM — последний этап, как в исходном пайплайне; для безопасности проверяется только непустота результата.

### 5.2. Cleanup — детерминированные правила

Правила применяются в порядке объявления в `CLEANUP_RULES` (`rules.ts`). Каждое правило — чистая функция `string → string`; статистика по правилу — факт изменения текста и дельта длины.

#### A. Механика (`mechanical.ts`)

| ID | Что делает | Как работает |
|---|---|---|
| `m-eol-bom` | Убирает BOM, нормализует переносы | `\uFEFF` → `""`; `\r\n`/`\r` → `\n` |
| `m-html-tags` | Убирает HTML-теги, декодирует entities | блочные `<p>`, `<div>`, `<li>`, `<h1>–<h6>`, `<br>` → переносы строк; прочие теги — удалить; декодировать `&nbsp;` → пробел, `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#39;`, `&laquo;`, `&raquo;`, `&mdash;`, `&ndash;`, `&hellip;` |
| `m-invisible` | Убирает невидимые символы | zero-width `\u200B–\u200D`, `\u2060`, `\uFEFF`, `\u180E`, soft hyphen `\u00AD` → `""`; неразрывные/узкие пробелы `\u00A0`, `\u202F`, `\u2007` → `" "` |
| `m-replacement-char` | Убирает символ замены | `\uFFFD` → `""` |
| `m-whitespace` | Нормализует пробелы в строках | серии пробелов и табов → один пробел; обрезать пробелы в начале/конце каждой строки |
| `m-blank-lines` | Ограничивает пустые строки | 3+ пустых строк подряд → максимум 2 (`\n{3,}` → `\n\n`); убрать пустые строки в начале и конце текста |

#### B. Артефакты файлов (`file-artifacts.ts`)

Правила перенесены из исходного пайплайна; для диктовки обычно срабатывают редко. Где отступление от исходника — оно указано явно.

| ID | Что делает | Как работает |
|---|---|---|
| `f-page-numbers` | Удаляет номера страниц | Только **отдельная строка** целиком: `12`, `- 12 -`, `— 7 —`, `Стр. 42`, `Страница 15 из 40`, `Page 3`. Регулярка на строку: `^(?:[-—–]\s*)?(?:\d{1,4}|(?:стр(?:аница)?|page)\.?\s*\d{1,4}(?:\s*(?:из\|of)\s*\d{1,4})?)(?:\s*[-—–])?$` (без учёта регистра). Внутри фразы («прочитай страницу 15») не трогаем — в диктовке это может быть смыслом |
| `f-headers-footers` | Удаляет повторяющиеся колонтитулы | Строки до 80 символов, встречающиеся ≥ 3 раз как целые строки; перед сравнением числа нормализуются в `#`; удаляются все вхождения таких строк |
| `f-dehyphenate` | Склеивает перенесённые слова | `([А-Яа-яЁёA-Za-z])-\n([а-яёa-z])` → склейка; если левая часть — короткая приставка/частица из списка (`по`, `из`, `во`, `со`, `ко`, `кто`, `что`, `где`, `как`, `какой`, `чей`, `то`, `либо`, `нибудь`, `таки`, `ка`, `де`, `с`), дефис сохраняется |
| `f-hard-wraps` | Склеивает жёсткие переносы внутри абзаца | Включается только при `JOIN_HARD_WRAPS = true` (по умолчанию `false` для голоса и текста; пригодится для будущего парсинга документов). Не склеивает, если строка заканчивается на `.!?:;…`, следующая начинается с заглавной или строка — маркер списка (`-`, `•`, `1.`) |
| `f-toc-dots` | Убирает точки-заполнители оглавлений | Строка вида `Раздел ........ 12` → `Раздел 12` (точки/многоточия ≥ 4 между текстом и номером) |

#### C. Дефекты речи/OCR (`defects.ts`)

| ID | Что делает | Как работает |
|---|---|---|
| `d-homoglyphs` | Исправляет латиницу в кириллице и наоборот | Анализ по словам-токенам (URL/e-mail/домены защищены `isProtectedToken`): если в слове больше кириллицы — латинские гомоглифы (`a→а`, `e→е`, `o→о`, `p→р`, `c→с`, `x→х`, `y→у`, `k→к`, `m→м`, `t→т`, `h→н`, `b→в` и заглавные аналоги) → кириллица; если больше латиницы — кириллические гомоглифы → латиница. Чисто латинские слова (бренды, `API`) не трогаем |
| `d-glue` | Разделяет слипшиеся слова | На границе кириллица/латиница внутри токена вставляет пробел: `словоword` → `слово word`, `wordслово` → `word слово` (кроме защищённых токенов) |
| `d-truncated` | Убирает обрезки слов | префикс-обрывок перед полным словом: `пробле- проблема` → `проблема`; висячий пробел в дефисе: `какой- то` → `какой-то`; короткий обрывок в конце: `сл-` (1–3 буквы) → `""` |
| `d-false-start-dash` | Убирает ложные старты с тире | `я хотел — нет, думаю` → `думаю`: только строчные обрывки до 3 слов; слова отмены: `нет`, `не`, `точнее`, `вернее`, `то есть` |
| `d-false-start-comma` | Убирает ложные старты с запятой | `в среду, нет, в четверг` → `в четверг` — логика как у тире, разделитель-запятая |
| `d-false-start-fragment` | Убирает обрывки с тире | `он был в чёр— в синей` → `он был в синей`; только строчные обрывки |
| `d-stutter` | Убирает заикание | `п-п-привет` → `привет`, `по-по-посмотрим` → `посмотрим`; минимум 2 буквы в повторяемом фрагменте (чтобы не съесть `э-э-э` — им занимаются speech-правила) |
| `d-repeated-words` | Убирает повторы слов | с дефисом: `да-да` → `да`, `вкусного-вкусного` → `вкусного`; с пробелом/запятой: `в в` → `в`, `забыл, да, забыл` → `забыл`; исключения: `очень-очень`, `чуть-чуть`, `еле-еле` |
| `d-ellipsis` | Убирает многоточия подвисаний | в начале текста `..., текст` → `текст`; после тире/многоточия `—,` → `—`, `…,` → `…`; внутри предложения `слово... ещё` → `слово, ещё`; если после многоточия повтор слова — удаляется |
| `d-hanging-prepositions` | Довешивает предлоги | проверяет последнее слово строки; список: `в`, `на`, `с`, `к`, `о`, `у`, `из`, `до`, `для`, `от`, `по`, `за`, `без`, `под`, `над`, `об`, `при`, `через`, `про`. Если следующая строка начинается со строчной — склеить перенос; если не со строчной — удалить висячий предлог |
| `d-punct-space` | Пробелы вокруг пунктуации | перед пунктуацией: `слово ,` → `слово,`; после: `слово,ещё` → `слово, ещё`; защищены URL, домены, e-mail |
| `d-slash-space` | Пробелы вокруг слэша | `и / или` → `и/или`; защищены URL и пути |
| `d-repeated-punct` | Повторы пунктуации | `,,` → `,`, `!!` → `!`, `??` → `?`, `....` → `...`, пустые скобки `()` → `""` |
| `d-empty-markers` | Удаляет строки-разделители | строки только из `- * • — _ =` (≥ 3 символов) → `""` |

#### D. Паразиты речи (`speech.ts` + словарь `speech-fillers.ts`)

Словарь — единый источник для cleanup (`s-fillers-always`, `s-fillers-delimited`) и валидатора (V11, V12). Уровни:

- **ALWAYS** (удаляются везде): `эээ`, `э-э-э`, `э-э`, `ммм`, `эм`, `хм`, `гм`, `эх`, `ну-у-у`, `ну-у`, `вот`, `ааа`, `амм`, `ам`, `угу`, `ага`, `мгм`.
- **MULTIWORD ANYWHERE** (удаляются везде): `как говорится`, `так сказать`, `скажем так`, `как бы`, `собственно говоря`, `короче говоря`, `прям скажем`, `к слову сказать`, `такой типа`, `ну просто`.
- **POSITIONAL** (удаляются только в границах: начало предложения, между запятыми, между тире, в конце фразы): `в общем-то`, `в общем`, `это самое`, `в принципе`, `по сути`, `по факту`, `в целом`, `на самом деле`, `грубо говоря`, `честно говоря`, `откровенно говоря`, `стало быть`, `короче`, `собственно`, `значит`, `блин`, `типа`, `слушай`, `понимаешь`, `знаешь`, `видишь ли`, `жесть`, `капец`, `пипец`, `прикинь`, `как его`, `походу`, `в смысле`, `наверное`, `честное слово`, `ну вот`, `ну`.
- **KEEP** (не удаляются, часто несут смысл): `то есть`, `например`, `кстати`, `вообще`, `просто`, `прям`, `прямо`.

| ID | Что делает | Как работает |
|---|---|---|
| `s-fillers-always` | Удаляет ALWAYS | `вот, думаю` → `думаю`, `эээ сделал` → `сделал`; удаляет вместе с запятой после себя |
| `s-fillers-delimited` | Удаляет POSITIONAL и MULTIWORD | начало предложения: `Ну, пошли` → `Пошли`; между запятыми: `мы, типа, сделали` → `мы сделали`; между тире: `план — короче — готов` → `план — готов`; в конце фразы: `сделано, да` → `сделано`. Особая логика «ну»: `ну и ладно` — не удалять (союз); `ну, пошли` → `пошли`; `мы, ну, сделали` → `мы сделали` |
| `s-elongated` | Нормализует растягивания | `да-а-а` → `да`, `ну-у-у` → `ну`, `нууу` → `ну`, `даааа` → `да`; аббревиатуры (`СССР`) не трогать |
| `s-punct-fix` | Чинит пунктуацию после удаления | `, ,` → `,`; запятая в начале `, текст` → `текст`; регистр после точки: `предложение. слово` → `предложение. Слово`; запятая после союза: `И, текст` → `И текст` |

### 5.3. Validate — критерии (только чтение)

`validate(text, { sourceLength }) → ValidationReport = { ok, violations: [{ criterion, count, samples, fixable, severity }] }`. `ok = true`, если нет нарушений с `severity: "error"`; предупреждения не валят `ok`. `samples` — до 3 примеров длиной до 60 символов. Нумерация сохранена из исходного пайплайна; `V21` не используется.

| ID | Что проверяет | Как работает | Fixable | Severity |
|---|---|---|---|---|
| V1 | Нет HTML | `/<[^>\n]{0,200}>/` или HTML-entity `/&(?:[a-z]+|#\d+|#x[0-9a-f]+);/i` | да | error |
| V2 | Нет пробелов в конце строк | `/[ \t]+$/gm` | да | error |
| V3 | Нет пробелов в начале строк | `/^[ \t]+/gm` | да | error |
| V4 | Не больше 2 пустых строк подряд | `/\n{3,}/` | да | error |
| V5 | Нет двойных пробелов/табов внутри строк | `/[ \t]{2,}/` | да | error |
| V6 | Нет символов замены | `/\uFFFD/` | да | error |
| V7 | Нет невидимых символов | `/[\u200B-\u200D\u2060\uFEFF\u00AD\u00A0\u202F\u2007\u180E]/` | да | error |
| V8 | Нет латиницы внутри русских слов | токенизация; слово с кириллицей и латиницей (кроме защищённых URL/e-mail/доменов) — нарушение | да | error |
| V9 | Нет висячих предлогов | последнее слово строки — предлог из списка `d-hanging-prepositions`, следующая строка непустая | да | error |
| V10 | Пробелы вокруг пунктуации/слэша | `/[ \t]+[.,;:!?]/`; `/(?<=[\p{L}\p{N}])[ \t]+\/[ \t]*(?=[\p{L}\p{N}])/u` (кроме защищённых токенов) | да | error |
| V11 | Нет паразитов ALWAYS | словарь ALWAYS с границами слова `(?<![\p{L}\p{N}_])…(?![\p{L}\p{N}_])` | да | error |
| V12 | Нет паразитов POSITIONAL/MULTIWORD в границах | шаблоны: начало предложения + запятая; между запятыми; между тире; в конце фразы; словарь `speech-fillers.ts` | да | error |
| V13 | Нет повторов слов | `/([A-Za-zА-Яа-яЁё]+)-\1/` (кроме `очень-очень`, `чуть-чуть`, `еле-еле`); повтор через пробел/запятую `\b(\w+)(?:\s+|\s*,\s*)\1\b` | да | error |
| V14 | Нет обрезков и заикания | `/\b([A-Za-zА-Яа-яЁё]{2,5})(?:-\1)+-/`; `/\b[A-Za-zА-Яа-яЁё]{1,3}-[ \t]*$/m` | да | error |
| V15 | Нет артефактов файлов | номер страницы отдельной строкой (как в `f-page-numbers`); строка-разделитель `/^[ \t]*([-*•—_=])\1{2,}[ \t]*$/m` | да | error |
| V16 | Текст непустой | есть хотя бы одна буква `/\p{L}/u` | нет | error |
| V17 | Доля кириллицы ≥ 50% | кириллические буквы / все буквы | нет | warning |
| V18 | Удалено ≤ 40% символов | `sourceLength ? 1 - text.length / sourceLength : 0 ≤ MAX_REMOVED_RATIO` | нет | warning |
| V19 | Нет ложных стартов | три шаблона для dash / comma / fragment (как в `d-false-start-*`) | да | error |
| V20 | Нет растягиваний | `/\b([A-Za-zА-Яа-яЁё]+)-([A-Za-z])\2+\b/`; повтор буквы 3+ раз внутри слова; аббревиатуры не трогать | да | error |
| V22 | Нет многоточий подвисаний | `...,`, `—,`, `…,`, несколько `...` подряд, многоточие внутри предложения вместо запятой | да | error |

### 5.4. Autofix — цикл починки

`runAutofix(text, sourceLength)`:

1. Проход (не больше `AUTOFIX_MAX_PASSES = 3`): `report = validate(current, { sourceLength })`; если `report.ok` — стоп.
2. Берём нарушения `severity = "error"` и `fixable = true`, по `CRITERION_RULES` собираем список id правил cleanup.
3. Применяем **только эти** правила к текущему тексту.
4. Если проход не изменил текст — стоп (защита от холостого цикла). Иначе следующий проход.
5. Возвращаем `{ text, passes, appliedRules, validation: report последнего прохода }`.

Карта `CRITERION_RULES`:

| Критерий | Правила |
|---|---|
| V1 | `m-html-tags` |
| V2, V3, V5 | `m-whitespace` |
| V4 | `m-blank-lines` |
| V6 | `m-replacement-char` |
| V7 | `m-invisible` |
| V8 | `d-homoglyphs`, `d-glue` |
| V9 | `d-hanging-prepositions` |
| V10 | `d-punct-space`, `d-slash-space` |
| V11 | `s-fillers-always` |
| V12 | `s-fillers-delimited` |
| V13 | `d-repeated-words` |
| V14 | `d-truncated`, `d-stutter` |
| V15 | `f-page-numbers`, `d-empty-markers` |
| V19 | `d-false-start-dash`, `d-false-start-comma`, `d-false-start-fragment` |
| V20 | `s-elongated` |
| V22 | `d-ellipsis` |

Критерии V16, V17, V18 не чинятся (`fixable: false`): после autofix они могут остаться в `validation.violations` как ошибка/предупреждения. V16 (пустой текст) на практике отсекается раньше в use case; если всё же возник — run завершается `FAILED` с `error = "empty_text"` (см. §6).

### 5.5. LLM-этап: точечные правки `input` → `replace`

- **Промпт** — строка `prompts.name = "transcript_cleanup"`; её `file_version` сохраняется в `assistant_runs.prompt_version`. Нет строки — `TranscriptPipelineError("prompt_not_configured")`.
- **Модель** — маленькая модель через Vercel AI Gateway (AI SDK), id — `LLM_MODEL` из `transcript/config.ts`; выбирается при реализации из актуального каталога Gateway. Аутентификация Gateway в v0/Vercel не требует ключей; локально вне Vercel может понадобиться `AI_GATEWAY_API_KEY`.
- **Запрос**: system = текст промпта, user = `autofix.text` (детерминированно очищенный текст). Текст голоса ≤ 5 минут и текст ≤ 10 000 символов помещаются в один запрос — чанкинг, параллельные запросы и fallback-модель в срезе не нужны. Таймаут `LLM_TIMEOUT_MS`; повторы — до `LLM_MAX_ATTEMPTS` попыток с короткой паузой на сетевой сбой/таймаут/429/5xx/пустой ответ/невалидный JSON.
- **Ожидаемый ответ** — строго JSON `{"edits":[{"input":"...","replace":"..."}]}`. Допускается снятие markdown-обёртки ```json … ```. Валидация Zod: `edits` — массив (≤ `LLM_MAX_EDITS`), у элемента `input` — непустая строка (≤ `LLM_MAX_EDIT_LENGTH`), `replace` — строка (≤ `LLM_MAX_EDIT_LENGTH`, допускается пустая). Невалидный ответ = неудачная попытка.
- **Применение диффа** (`applyReplaceEdits(text, edits)`): правки применяются последовательно к текущему тексту; для каждой ищем точное вхождение `input` (case-sensitive, без нормализации):
  - ровно одно вхождение → заменяем на `replace`;
  - ноль вхождений → пропускаем, причина `not_found`;
  - больше одного вхождения → пропускаем, причина `ambiguous` (не угадываем, какую из фраз имела в виду модель);
  - пустой `input` → пропуск, причина `invalid`.

  Результат: `{ text, applied, skipped: [{ index, inputPreview (≤ 80 символов), reason }] }`.
- **Сохранение диффа**: `llm_diff` = распарсенный массив `edits` в том виде, как его вернула модель (включая пропущенные правки). Если модель не дала валидного списка — `llm_diff = null`.
- **Фолбэки** (ошибка LLM не роняет пайплайн и не переводит run в `FAILED`):
  - сеть/таймаут/429/5xx/пустой ответ/невалидный JSON после всех попыток → `llm.status = "reverted"`, `errorCode = "llm_unavailable" | "llm_empty_response" | "llm_invalid_response"`, `textAfter = autofix.text`, `llm_diff = null`;
  - применили правки, но текст стал пустым / без букв → `llm.status = "reverted"`, `errorCode = "llm_emptied_text"`, `textAfter = autofix.text`, при этом `llm_diff` сохраняем (видно, что предлагала модель);
  - модель вернула `{"edits":[]}` или все правки пропущены → `llm.status = "ok"`, `textAfter = autofix.text` (или текст с применёнными правками), счётчики в stats.

### 5.6. `pipeline_stats` (jsonb)

Структура (v1), пример:

```json
{
  "version": 1,
  "inputChars": 1420,
  "outputChars": 1180,
  "removedRatio": 0.169,
  "cleanup": { "changedRules": [{ "id": "s-fillers-always", "charsDelta": -18 }] },
  "autofix": { "passes": 1, "appliedRules": ["m-whitespace"] },
  "validation": {
    "ok": true,
    "violations": [{ "criterion": "V17", "count": 1, "samples": ["example sample"], "fixable": false, "severity": "warning" }]
  },
  "llm": {
    "status": "ok",
    "errorCode": null,
    "model": "<id модели>",
    "attempts": 1,
    "promptName": "transcript_cleanup",
    "promptVersion": "1",
    "editsReturned": 3,
    "applied": 2,
    "skipped": [{ "inputPreview": "ну вот мы с тобой...", "reason": "not_found" }]
  }
}
```

Поля необязательные (например, `llm` отсутствует, если до LLM не дошли) — допускаются `null`/отсутствие. В `skipped` не хранить длинные фрагменты, только `inputPreview`.

## 6. Сценарии приёма и работа с контекстом

### 6.1. Голос — `acceptVoiceInput`

Вход use case: `{ audio: Buffer | Uint8Array, mimeType: string, durationMs?: number }` (валидацию формата/лимитов уже сделал route handler). Шаги:

1. `assistant = getAssistantByKey("main")`. Нет ассистента → ошибка конфигурации, run не создаётся, API 503.
2. `run = createProcessingRun(assistant.id)` — `status = PROCESSING`.
3. `groq-stt.transcribeAudio(...)` → `rawText`. Ошибка адаптера → `failRun(run.id, { error: "stt_failed" })`, клиенту 502. `text_before` остаётся NULL.
4. Если в `rawText` нет букв (`/\p{L}/u`) → `failRun(run.id, { textBefore: rawText, error: "empty_transcript" })`, клиенту 422.
5. `finalizeTranscript(rawText, deps)`:
   - успех → `result`;
   - `prompt_not_configured` → `failRun(run.id, { textBefore: rawText, error: "prompt_not_configured" })`, клиенту 500;
   - любая другая ошибка пайплайна → `failRun(run.id, { textBefore: rawText, error: "pipeline_failed" })`, клиенту 500.
   Если после autofix `validation` содержит V16 (текст без букв) → `failRun(..., error: "empty_text", pipelineStats: result.stats)`, клиенту 422.
6. `contentHash = sha256(result.textAfter)` в hex.
7. `completeRunWithContext({ runId: run.id, assistantId: assistant.id, textBefore: rawText, textAfter: result.textAfter, llmDiff: result.llmDiff, promptVersion: result.promptVersion, contentHash, pipelineStats: result.stats })`.
8. Ответ: `{ id: run.id, text: result.textAfter, createdAt }`.

Ошибка на шаге 7 (транзакция откатилась, run остался `PROCESSING`) → best-effort `failRun(run.id, { error: "save_failed" })`, клиенту 500.

### 6.2. Текст — `acceptTextInput`

Вход: `{ text: string }`. Route handler проверяет: строка, после `trim()` непустая, есть буквы, длина ≤ `MAX_TEXT_LENGTH` (10 000); иначе 400 и запись не создаётся.

Далее: ассистент `main` → `createProcessingRun` → `text_before = text` (как отправлено, без изменений) → тот же общий шаг `finalizeTranscript` → `sha256` → `completeRunWithContext`. Whisper не вызывается. Текстовый ввод проходит **весь** пайплайн (cleanup → autofix → LLM): единая финализация для всех входов. Ответ тот же, что у голоса.

Общую часть шагов 5–7 (финализация, проверка V16/ошибок, хэш, завершение run) вынести в `finalize-run.ts` и использовать в обоих use case, чтобы не дублировать обработку ошибок.

### 6.3. Завершение run и контекст — `completeRunWithContext`

Одна транзакция (`getDb().transaction`):

1. `UPDATE assistant_runs SET status='DONE', text_before, text_after, llm_diff, prompt_version, content_hash, pipeline_stats, error=NULL, updated_at=now() WHERE id = $runId AND status='PROCESSING' RETURNING created_at`. Нет строки → ошибка завершения (защита от повторного завершения).
2. `INSERT INTO assistant_context (assistant_id, run_id, text, status) VALUES (..., 'IN_CONTEXT')`.
3. `UPDATE assistant_context SET status='ARCHIVED' WHERE assistant_id = $assistantId AND status='IN_CONTEXT' AND id NOT IN (SELECT id FROM assistant_context WHERE assistant_id = $assistantId AND status='IN_CONTEXT' ORDER BY created_at DESC, id DESC LIMIT 20)`.

Чистую функцию отбора «какие id оставить в окне» вынести в отдельный helper и покрыть тестом. `failRun(id, patch)` обновляет только `PROCESSING`-run: `status='FAILED'`, `error`, при наличии `text_before`/`pipeline_stats`, `updated_at=now()`; если run уже не `PROCESSING` — no-op.

### 6.4. Статусы и ошибки API

Ответ успеха: `200 { "id": "<run uuid>", "text": "<итоговый текст>", "createdAt": "<ISO>" }`.
Ответ ошибки: `{ "error": { "code": "<код>", "message": "<текст для пользователя>" } }`.

| Ситуация | `assistant_runs.status` | HTTP | Что видит пользователь |
|---|---|---|---|
| Успех (голос/текст) | `DONE` | 200 | Готовый текст на `/voice/review` + запись в истории |
| LLM упал / вернул мусор / опустошил текст | `DONE` (текст после autofix, `llm.status = "reverted"`) | 200 | Текст, без акцента на сбое |
| Whisper упал | `FAILED`, `error="stt_failed"` | 502 | «Не удалось распознать, попробуйте ещё раз» |
| Whisper вернул текст без букв | `FAILED`, `error="empty_transcript"` | 422 | «Не удалось распознать речь» |
| Нет промпта `transcript_cleanup` | `FAILED`, `error="prompt_not_configured"` | 500 | «Сервис временно недоступен» |
| Внутренняя ошибка пайплайна / сохранения | `FAILED`, `error="pipeline_failed"` / `"save_failed"` | 500 | «Сервис временно недоступен» |
| Неверный запрос: нет файла, MIME не из allowlist, размер > 20 МБ, длительность > 5 мин, пустой текст, длина > 10 000 | запись не создаётся | 400 | «Слишком длинная запись» / «Неподдерживаемый формат» / «Введите текст» и т. п. |
| Нет БД / ассистента `main` | записи нет или `FAILED` при сбое записи | 503 | «Сервис временно недоступен» |

Записи `FAILED` в историю не выводятся. В логах не писать текст транскрипта, аудио и ключи.

### 6.5. Route handlers

- `POST /api/voice/transcriptions` (`runtime = "nodejs"`): `multipart/form-data`; поля `audio` (файл) и `durationMs` (число строкой, опционально). Проверки до чтения тела в память: `Content-Length` ≤ лимит с запасом; затем `request.formData()`, проверить наличие файла, MIME из allowlist (`audio/webm`, `audio/ogg`, `audio/mp4`, `audio/mpeg`, `audio/wav` — с учётом параметра `;codecs=...`, сравнивать базовый MIME), `file.size ≤ MAX_AUDIO_BYTES`, `durationMs` (если передан) — число 0 < durationMs ≤ `MAX_AUDIO_DURATION_MS`. Маппинг ошибок use case в статусы по таблице §6.4.
- `POST /api/assistant/text-inputs` (`runtime = "nodejs"`): JSON; проверить `Content-Type`, что тело — объект с `text: string`, лимиты из `config.ts`; вызвать `acceptTextInput`.
- Оба route handler — тонкие: разбор запроса → вызов use case → JSON-ответ. Не логируют тело запроса.

## 7. Mini App

### 7.1. Фича `voice-recording`

- `use-voice-recorder.ts` (клиентский хук):
  - состояния `idle → requesting → recording ⇄ paused → stopping → (idle)`; `uploading`/`processing` — внешние состояния страницы (или часть объединённого состояния в `VoicePage`), а `error` — с текстом ошибки;
  - `start()`: `getUserMedia({ audio: true })`; отказ/нет микрофона → `error` с понятным текстом, кнопка повтора; `MediaRecorder` с MIME по приоритету `audio/webm;codecs=opus` → `audio/ogg;codecs=opus` → `audio/mp4` → первый поддерживаемый `MediaRecorder.isTypeSupported`; если `MediaRecorder`/подходящий формат недоступны — `error` «Запись недоступна в этом браузере»;
  - запись чанками (`ondataavailable`), таймер — существующая логика `startedAtRef`/`accumulatedMsRef` (учесть паузы); лимит 5 минут: по достижении — автоматическая остановка (как «Стоп»);
  - `togglePause()` — `MediaRecorder.pause()/resume()` + таймер;
  - `stop()` → `stopping`: собрать `Blob` из чанков, остановить треки, вернуть `{ blob, durationMs, mimeType }` (через колбэк/промис в `VoicePage`);
  - `cancel()` — остановить запись и освободить микрофон без отправки; на unmount — остановить треки.
- `ui/voice-recorder.tsx` становится презентационным: принимает состояние и колбэки (`status`, `seconds`, `error`, `onStart`, `onTogglePause`, `onStop`, `onCancel`). В `idle` показывается кнопка «Начать запись» (сейчас запись «начинается» сразу — это нужно изменить). В `requesting` — ожидание разрешения; в `uploading`/`processing` — статус «Распознаём…»/«Обрабатываем…» и заблокированные кнопки (кроме разумного минимума). Ошибки — через существующие примитивы (`InfoNote` или текст в карточке). `RecorderStatusBadge`, `RecorderTimer` обновить под новый `RecorderStatus`; `Waveform` оставить.
- `lib/api.ts`: `submitVoiceRecording(blob, durationMs)` → `FormData` с полями `audio` (имя файла с расширением по MIME) и `durationMs`; `submitTextInput(text)` → JSON. Оба возвращают `{ id, text, createdAt }` или бросают типизированную ошибку с `message` из ответа API.

### 7.2. Страница `/voice` (`src/views/voice/ui/voice-page.tsx`, клиентский)

- `PageHeading` остаётся; ниже — переключатель режимов «Голос / Текст» на существующем `SegmentedTabs`.
- Режим «Голос»: `VoiceRecorder` + хук `useVoiceRecorder`. По завершении записи (`stop`) — `submitVoiceRecording` → состояние `processing` («Распознаём…») → `router.push("/voice/review?runId=" + result.id)`. Ошибка отправки/сервера → `error` с сообщением из API и возможностью записать заново.
- Режим «Текст»: `textarea` через существующие примитивы (`Field`) + кнопка отправки; лимит 10 000 символов (можно счётчик); во время отправки — disabled + «Обрабатываем…»; успех → тот же переход на `/voice/review?runId=<id>`; ошибка — сообщение.
- На время `uploading`/`processing` отмена записи недоступна; повторный тап по «Стоп» игнорируется. `resetVoiceDraft` и `useTaskStore` со страницы убрать.
- `InfoNote` с подсказкой про диктовку можно сохранить.

### 7.3. Страница `/voice/review`

- `src/app/voice/review/page.tsx` — серверная обёртка: `const sp = await searchParams; const runId = typeof sp?.runId === "string" ? sp.runId : undefined; return <VoiceReviewPage runId={runId} />`.
- `src/views/voice-review/ui/voice-review-page.tsx` — async server component:
  - получить ассистента `main`; если БД/конфиг недоступны или ассистента нет — отрисовать `PageHeading` + `EmptyState`/`InfoNote` «История пока недоступна» (не падать);
  - выбранный run: по `runId` (`getRunById`, учитывать только `DONE`), иначе `getLatestDoneRun`; если `runId` не найден — показать пояснение «Транскрипт не найден» и историю;
  - история: `listDoneRuns(assistant.id, 50)` (только `DONE`, сортировка `created_at DESC`);
  - верхний блок — `Card` с полным текстом выбранного транскрипта и датой (`formatDateTime(createdAt.toISOString())`);
  - ниже — список истории: дата/время + текст (полный, с переносом); каждый элемент — `Link` на `/voice/review?runId=<id>` для выбора (текущий визуально выделен); при желании — `EmptyState`, если записей нет;
  - никаких кнопок редактирования и меток «Голос/Текст» (источник не храним).

### 7.4. Удаление старого

- `src/widgets/app-shell/ui/app-shell.tsx`: убрать `import { installMockData } from "@/mock"` и вызов `installMockData()`.
- Удалить `src/features/voice-draft-review/**`, `src/mock/**`, `public/mock/**`.
- В `src/entities/task/model/types.ts` удалить `VoiceDraftTask`; в `store.ts` — поля и методы `voiceDraft`, `voiceRecordingSeconds`, `resetVoiceDraft`, `updateVoiceDraft`, `confirmVoiceDraft` и их использование в `confirmVoiceDraft`/`addTask` и т. п. После удаления `rg "voiceDraft|resetVoiceDraft|updateVoiceDraft|confirmVoiceDraft|voice-draft-review|@/mock|installMockData"` по `src/` должен быть пуст. Остальные экраны после удаления моков показывают пустые состояния — это ожидаемо.

## 8. Конфигурация, окружение, зависимости

- `src/config/env.ts`: `getDatabaseUrl()` → `process.env.DATABASE_URL`; `getGroqApiKey()` → `process.env.GROQ_API_KEY`; при отсутствии — типизированная ошибка конфигурации. Не читать env на верхнем уровне модулей.
- `src/server/modules/assistant/config.ts`, `transcript/config.ts`, `src/server/integrations/ai/config.ts` — все лимиты/пороговые значения/модели (см. §4.2).
- `.env.example` (не секреты): `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/ai_assistant`, `GROQ_API_KEY=`, и закомментированный `AI_GATEWAY_API_KEY=` с пояснением, что в v0/Vercel он не нужен.
- Секреты не попадают в клиент, в blueprint и в репозиторий (`.env*` уже в `.gitignore`).
- Новые зависимости: `drizzle-orm`, `pg`, `ai`, `zod`; dev: `drizzle-kit`, `@types/pg`, `tsx`, `dotenv`, `vitest`. Установка — `pnpm add`.
- Локальный запуск БД (вне v0, на машине разработчика): PostgreSQL 13+, `pnpm db:generate`, `pnpm db:migrate`, `pnpm db:seed`, `pnpm dev`. `db:seed` грузит `.env`/`.env.local` через `dotenv`, использует `getDb()`.

## 9. Проверка

### 9.1. Обязательные автоматические проверки

- `pnpm typecheck` — без ошибок.
- `pnpm test` (vitest, node-окружение, без сети и БД) — минимум:
  - cleanup: по представителю из каждой группы правил (HTML/невидимки, страницы/колонтитулы/переносы, гомоглифы/ложные старты/повторы/заикание, паразиты ALWAYS/POSITIONAL, «ну»-исключение, защита URL/e-mail);
  - validate: срабатывание критериев V1–V20, V22, `ok` не зависит от warning-ов, V18 считается от `sourceLength`;
  - autofix: чинит fixable-нарушения, `passes ≤ 3`, останавливается на `ok` и при отсутствии изменений;
  - `applyReplaceEdits`: единственное вхождение применяется; отсутствие → `not_found`; несколько вхождений → `ambiguous`; последовательные правки видят изменения предыдущих; `replace: ""` удаляет; пустой `input` → `invalid`;
  - `finalizeTranscript` с подставными зависимостями: валидные правки → `textAfter` изменён, `llm.status = "ok"`, `llmDiff` сохранён; модель бросает ошибку/возвращает невалидный JSON/пустой список → соответствующий статус и откат к тексту после autofix; правки опустошают текст → `reverted` + `llmEmptiedText`; отсутствие промпта → `TranscriptPipelineError("prompt_not_configured")`;
  - helper отбора контекста: из 21/25 записей в окне остаются 20 последних, остальные — кандидаты на `ARCHIVED`;
  - `sha256` даёт стабильный hex на одинаковом тексте.

### 9.2. Проверка на локальной БД (PostgreSQL, вручную или скриптом)

- `pnpm db:migrate` применяется на чистую БД; `pnpm db:seed` повторно запускается без ошибок и не дублирует строки; в `assistants` одна строка `main`, в `prompts` — `transcript_cleanup` и `assistant_main`.
- После успешного голосового и текстового входа: `assistant_runs` → `DONE`, заполнены `text_before`, `text_after`, `llm_diff` (если модель ответила валидно), `prompt_version`, `content_hash`, `pipeline_stats`; в `assistant_context` строка `IN_CONTEXT` с `run_id`.
- 21+ успешных прогонов: в `assistant_context` строк больше 20, но `IN_CONTEXT` ровно 20 (последние), остальные `ARCHIVED`.
- Сбой LLM (недоступный Gateway/неверный модель-id): run `DONE`, текст после autofix, `pipeline_stats.llm.status = "reverted"`.
- Отсутствие промпта `transcript_cleanup`: run `FAILED`, `error = "prompt_not_configured"`.
- Без `DATABASE_URL`: `pnpm build` не падает; API отвечает 503; `/voice/review` показывает пустое состояние.

### 9.3. Ручной сценарий в браузере (локально, с БД и ключами)

1. `/voice` → «Начать запись» → разрешение → запись → «Стоп» → «Распознаём…» → редирект на `/voice/review?runId=…` → виден итоговый текст и история.
2. Отказ в доступе к микрофону → понятная ошибка, приложение не падает.
3. Вкладка «Текст» → отправка → тот же экран результата, запись в истории.
4. Слишком большой файл/пустой текст → 400 и сообщение, записей в БД не прибавилось.
5. Обновить `/voice/review` без `runId` → показывается последний `DONE`.

## 10. Порядок работ

1. Зависимости (`pnpm add`), `drizzle.config.ts`, `src/config/env.ts`, `.env.example`.
2. Схема Drizzle (4 таблицы + enum'ы) → `pnpm db:generate` → миграция; сид (ассистент, промпты) → `db:seed`.
3. Репозитории: `assistants`, `prompts`, `assistant-runs` (включая транзакцию `completeRunWithContext`), `assistant-context` + helper окна 20.
4. Пайплайн `transcript/`: `types.ts`, `config.ts`, cleanup-правила и словари, `validate.ts`, `autofix.ts`, `apply-diff.ts`, `llm-cleanup.ts`, `pipeline.ts`; юнит-тесты.
5. Адаптеры `groq-stt.ts`, `gateway-cleanup-model.ts`; use cases `acceptVoiceInput`, `acceptTextInput`, общий `finalize-run.ts`; route handlers.
6. Фронт: рекордер и API-клиент в `features/voice-recording`, `views/voice`, `views/voice-review`, `app/voice/review/page.tsx`.
7. Удаление моков, `voice-draft-review`, `voiceDraft`; чистка импортов.
8. Проверка по §9; коммит в рабочую ветку.

## 11. Решения по умолчанию и открытые места

1. **Модель LLM** — конкретный id маленькой модели берётся из актуального каталога Vercel AI Gateway на этапе реализации; в плане зафиксированы только требования (маленькая, быстрая, следует JSON-инструкции, русский язык) и место хранения (`LLM_MODEL` в `transcript/config.ts`). Проверять по skill `ai-sdk`.
2. **Groq Whisper** — прямой вызов Groq API с `GROQ_API_KEY` (не Marketplace-интеграция), модель `whisper-large-v3`, язык `ru`. Ключ в воркспейсе не задан — локально его добавляет разработчик.
3. **Текстовый ввод** — проходит тот же пайплайн, что и голос, кроме Whisper; `source` не храним. Исходный вариант «текст без очистки» отклонён в пользу единого пути.
4. **Правило применения правки LLM**: только при единственном точном вхождении `input`; неоднозначные и ненайденные правки пропускаются и видны в `pipeline_stats.llm.skipped` и в `llm_diff`.
5. **Сбой LLM не роняет диктовку**: run завершается `DONE` с детерминированным текстом (`llm.status = "reverted"`). Отсутствие промпта — ошибка конфигурации (`FAILED`).
6. **Файловые правила `f-*`** перенесены в cleanup, но `f-hard-wraps` по умолчанию выключен (текст с ручными переносами строк не должен склеиваться); `f-page-numbers` и V15 срабатывают только на отдельную строку-номер, чтобы не удалять «страницу 15» из смысла фразы.
7. **Чанкинг LLM не реализуется**: лимиты входа (5 минут аудио, 10 000 символов текста) укладываются в один запрос.
8. **ID таблиц** — uuid везде, включая `prompts` (во фрагменте из другого проекта использовался cuid; текущему проекту cuid-зависимость не нужна).
9. **Авторизация** не входит в срез: до публичного деплоя endpoints нужно закрыть проверкой Telegram `initData` и allowlist (этап 2 MainPlan). Сейчас `assistant` один (`main`), пользователь один.
10. **Сырой выход Whisper** теперь хранится (`text_before`), а также `text_after`, `llm_diff` — по новому требованию. Не храним `source`/`channel`, длительность, модель STT; при необходимости поля добавляются отдельной миграцией.
11. **Версии промптов**: одна строка на имя; при правке текста промпта `file_version` поднимается вручную (сид не перезатирает существующие строки). UI редактирования промптов — вне среза.
