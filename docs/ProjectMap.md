# ProjectMap — карта документации и текущего состояния проекта

**Дата сверки с кодом:** 01.01.2027

Единая карта всех `.md`-документов репозитория и краткий срез того, что уже реализовано в коде.

## Обозначения статусов

- **Актуальная** — соответствует текущему коду и/или остаётся действующим справочником без противоречий.
- **Частично** — основа верна, но часть деталей устарела или не отражает последние изменения в коде/БД.
- **Неактуальная** — исторический план, устаревшая заглушка или документ, чьи утверждения уже не соответствуют текущему состоянию репозитория.

---

## 1. Карта документации

| Дока | Где находится | Статус | Кратко по ней и расхождения с кодом |
|---|---|---|---|
| `README.md` (карта `docs/`) | [`docs/README.md`](README.md) | Частично | Оглавление раздела `docs/` и правила размещения документов. Не содержит `VoiceStepV2.md`, `voice-step-v2-plan.md`, `feature/README.md`, `ProjectsLittleData.md` и `ProjectMap.md`; ошибочно указывает, что `VoiceValidation.md` загружается только вручную. |
| `MainPlan.md` | [`docs/MainPlan.md`](MainPlan.md) | Частично | Главный технический план всего продукта (v1.1 от 30.12.2026: дополнен «Картой проектов и приоритеты» — 7 базовых проектов, 2-уровневые подпроекты, приоритеты `P1/P2/P3`, раздельные контуры, правила ИИ, статусы договорённостей и фазирование доменов Фаз 1–3). Как целевое ТЗ актуален; в части монорепо `apps/web` + `apps/api` отличается от исходного описания `src/server/`. |
| `FirstandRefactoring.md` | [`docs/FirstandRefactoring/plan/FirstandRefactoring.md`](FirstandRefactoring/plan/FirstandRefactoring.md) | Актуальная | Утверждённый план рефакторинга Фазы 1 (1A + 1B единым заходом): миграция `0006` (подпроекты `parent_id` глубиной ≤ 2 с триггером БД, `priority`/`lifecycle`/`role_summary`/`rules`, расширение `tasks` и `project_notes` с `agreement_status`/`superseded_by_id`), сброс тестовых и запись 7 канонических проектов, обновление `CommandRun`/промптов, REST API, подтверждения `pending_actions` и их UI-карточки в `apps/web`. |
| `MAIN_FRONTEND_VISION.md` | [`docs/frontend/MAIN_FRONTEND_VISION.md`](frontend/MAIN_FRONTEND_VISION.md) | Частично | Обзор фронтенда: FSD-слои, маршруты App Router, Zustand-сторы, фичи, потоки данных. Расходится с кодом: указывает пути `src/...` вместо `apps/web/src/...`, пишет «Backend/API/БД нет», описывает удалённые `src/mock`, `public/mock` и `features/voice-draft-review`, а также заглушечный рекордер без `MediaRecorder`. Не описывает добавленные `features/assistant-models`, `shared/api/base-url.ts` и реальную интеграцию `/voice` и `/voice/review` с API. |
| `README.md` (transcript-agent) | [`docs/transcript-agent/README.md`](transcript-agent/README.md) | Частично | Границы и структура раздела transcript agent (верно указывает монорепо `apps/web` + `apps/api` и разделение OpenRouter/ClaudeHub). Устарел: в таблице нет `VoiceStepV2.md` и `voice-step-v2-plan.md`; упоминается удалённая таблица `assistant_costs` (удалена в миграции `0001_voice_step_v2.sql`). |
| `README.md` (feature) | [`docs/transcript-agent/feature/README.md`](transcript-agent/feature/README.md) | Частично | Оглавление реализованных возможностей transcript agent (`VoiceStep.md` и `VoiceStepV2.md`). Корректно направляет между ними, но не отражает упрощение `costs` и `pipeline_stats` из миграции `0002_slim_pipeline_data.sql`. |
| `VoiceStep.md` | [`docs/transcript-agent/feature/VoiceStep.md`](transcript-agent/feature/VoiceStep.md) | Частично | Архитектура пайплайна `AssistantRun → VoiceRun → ValidationRun`, контракты этапов, Cleaner/Autofix (включая кеш матчей), LLM Run, DiffApply, коды ошибок и бенчмарк `Data/voice-step/`. Смешанное состояние: формат `costs` и `pipelineStats` уже частично обновлён под миграцию `0002`, но persistence всё ещё описан как одна финальная транзакция (до V2), а в §6 указано, что `seed.ts` не добавляет `voice_validation` (по факту уже добавляет версию `2`). |
| `VoiceStepV2.md` | [`docs/transcript-agent/feature/VoiceStepV2.md`](transcript-agent/feature/VoiceStepV2.md) | Частично | Подробное описание V2: инкрементальная запись прогресса `stage` (`stt → validation → saving → done`), `observers.onTranscript`, `withDbRetry`, fallback-цепочки LLM (`deepseek-v4.1-flash-1017` → `Qwen-3.8-Max` → `kimi-k3.1-pro`) и STT (`STT_CHAIN`), удаление `assistant_costs` и `updated_at`. Устарела в части структуры `costs` и `pipeline_stats`: в коде после `0002_slim_pipeline_data.sql` `costs` хранит только `number \| null` по этапам (без `providerId`, `modelId`, `requests`, `usageByModel`), а `pipeline_stats` — только массивы кодов ошибок `string[]`. |
| `transcript-step-plan.md` | [`docs/transcript-agent/plan/transcript-step-plan.md`](transcript-agent/plan/transcript-step-plan.md) | Неактуальная | Первоначальный пошаговый план среза 1 (реализован и помечен внутри как историческая спецификация). Описывает старую папку `server/`, Groq для STT, старый промпт `transcript_cleanup`, таблицу `assistant_costs` и план удаления моков. |
| `voice-step-v2-plan.md` | [`docs/transcript-agent/plan/voice-step-v2-plan.md`](transcript-agent/plan/voice-step-v2-plan.md) | Неактуальная | План реализации VoiceStep V2 — внутри помечен как «не реализовано», но по факту уже выполнен (миграция `0001_voice_step_v2.sql`, инкрементальный прогресс, `withDbRetry`, fallback LLM и STT есть в коде), а формат `costs`/`pipeline_stats` затем дополнительно упрощён в `0002_slim_pipeline_data.sql`. |
| `README.md` (refactoring) | [`docs/transcript-agent/refactoring/README.md`](transcript-agent/refactoring/README.md) | Неактуальная | Заглушка раздела рефакторинга. Единственный указанный кандидат («удаление моков и `voice-draft-review`») уже выполнен в `apps/web`. |
| `VoiceValidation.md` | [`docs/Prompt/VoiceValidation.md`](Prompt/VoiceValidation.md) | Частично | System-промпт `voice_validation` для JSON diff в LLM-этапе ValidationRun. Текст промпта актуален и напрямую читается скриптами `Data/voice-step/run-benchmark.ts` и `apps/api/src/scripts/update-voice-validation-prompt.ts`. Устарели служебные пометки: `Suggested file_version: 1` и «не сидится автоматически» — в `apps/api/src/shared/db/seed.ts` и `update-voice-validation-prompt.ts` уже используется версия `2`. |
| `README.md` (AsistantRunConnect) | [`docs/AsistantRunConnect/README.md`](AsistantRunConnect/README.md) | Актуальная | Границы и структура мини-фичи подключения `assistant_runs` к журналу действий `/settings/audit`. |
| `AsistantRunConnect.md` | [`docs/AsistantRunConnect/feature/AsistantRunConnect.md`](AsistantRunConnect/feature/AsistantRunConnect.md) | Актуальная | Реализация эндпоинта `GET /api/assistant/runs/history`, персистентного `useAuditStore` (`localStorage`), дедупликации и ленивой дозагрузки на `/settings/audit`. |
| `AsistantTools.md` | [`docs/assistan/AsistantTools.md`](assistan/AsistantTools.md) | Актуальная | Реестр всех 19 описанных инструментов/намерений ассистента (`ASSISTANT_TOOLS` из `seed.ts` и §5.3 `MainPlan.md`) с отметками `✅`/`❌` по фактической реализации, а также сводка существующих HTTP-ручек. |
| `remind-create-plan.md` | [`docs/Handles/remind-create/plan/remind-create-plan.md`](Handles/remind-create/plan/remind-create-plan.md) | Неактуальная | Реализованный план ручки `reminder.create` и гибридного поиска задач (`Vector 4096 + FTS + pg_trgm + RRF`). В итоговой реализации дополнительно удалена `search_embeddings` (`0011`), `RRF k` понижен до `50`, добавлен fast-path `<= 15` задач для `mode: "candidates"`. |
| `RemindCreate.md` | [`docs/Handles/remind-create/feature/RemindCreate.md`](Handles/remind-create/feature/RemindCreate.md) | Актуальная | Техническое описание реализованной ручки `reminder.create` (`retrieve → propose`, замена активного `PENDING` без дубля, дефолт `±2 ч`, `NEEDS_CLARIFICATION` с кандидатами `target_task`), `tasks.embedding` (`vector(4096)`, `OPENROUTER_EMBEDING_KEY`), write-path/lazy backfill, гибридного поиска (`candidates` с fast-path `<= 15` / `duplicates` с `preserveSimilarityScore`), `RRF k = 50`, диспетчеризации `PATCH`/`confirm()` и UI-карточки/редактирования в `apps/web`. |
| `AgentReminderCreate.md` | [`docs/Prompt/AgentReminderCreate.md`](Prompt/AgentReminderCreate.md) | Актуальная | Runtime-промпт `agent_reminder_create` для выбора `taskId` из списка кандидатов и извлечения `reminder` (автосидируется `seed.ts` после `agent_handlers_base` и перед `agent_reminder_rules`). |
| `FrontendRefactorV1.md` | [`docs/FrontendRefactorV1/feature/FrontendRefactorV1.md`](FrontendRefactorV1/feature/FrontendRefactorV1.md) | Актуальная | Рефакторинг навигации (ветка `FrontentRefactorV1`): центральная вкладка `/agent` со встроенным голосом/текстом, удаление `/voice`, `/voice/review` и `/summary`, переименование «Сводки» в `/tasks`, асинхронный ответ `202 Accepted` для голоса/текста, `GET /api/assistant/runs/:id` для любых статусов и персистентный `useAssistantRunStore` (`localStorage`) с защитой от ухода во время записи. |
| `ProjectsLittleData.md` | [`ProjectsLittleData.md`](../ProjectsLittleData.md) | Актуальная | Реестр 5 проектов верхнего уровня («Саморазвитие», «Движение „Здоровье Здоровых“», «Impact комитет», «Экстракт», «Ремонт»), их внутренняя структура и правила классификации материалов (версия 1.0). В `docs/README.md` пока не упомянут. |
| `AGENTS.md` (корень) | [`AGENTS.md`](../AGENTS.md) | Актуальная | Автогенерируемые правила Next.js для AI-агентов (предупреждение о breaking changes и `node_modules/next/dist/docs/`). |
| `AGENTS.md` (web) | [`apps/web/AGENTS.md`](../apps/web/AGENTS.md) | Актуальная | Такая же автогенерируемая копия правил Next.js внутри `apps/web`. |

---

## 2. Что уже есть в проекте

### Общая структура

Монорепозиторий на `pnpm` workspaces (`pnpm-workspace.yaml`):

- `apps/web` — Next.js 16 (App Router), React 19, TypeScript 7, Tailwind CSS v4, Zustand 5, SWR.
- `apps/api` — Fastify 5, TypeScript 5.9, Drizzle ORM, PostgreSQL (`pg`), Zod, Vitest.
- `Data/voice-step` — набор из 20 тестовых кейсов (`benchmark-run.json`) и CLI-бенчмарк пайплайна без БД (`run-benchmark.ts`, команда `pnpm benchmark:voice`).
- `docs` — документация проекта.

### Бэкенд (`apps/api`)

Реализован **transcript agent** (приём голоса/текста → очистка → сохранение в БД → история → список моделей):

- **HTTP-эндпоинты** (`apps/api/src/app/routes/`):
  - `POST /api/voice/transcriptions` — приём аудио (`multipart/form-data`, синхронная валидация MIME/размера/длительности), фоновый запуск пайплайна, немедленный ответ `202 Accepted`.
  - `POST /api/assistant/text-inputs` — приём готового текста (синхронная валидация, пропускает STT), фоновый запуск пайплайна, немедленный ответ `202 Accepted`.
  - `GET /api/assistant/runs` — история успешных прогонов (`DONE`).
  - `GET /api/assistant/runs/:id` — состояние конкретного запуска с любым статусом (`PROCESSING` / `DONE` / `FAILED`).
  - `GET /api/assistant/runs/history` — минимальная история прогонов для журнала действий (`id`, `source`, `stage`, `status`, `text`, `error`, `createdAt`, включая `PROCESSING`/`FAILED`).
  - `GET /api/assistant/models` — публичная конфигурация провайдеров, моделей и цепочек из реестра.
- **Пайплайн обработки** (`apps/api/src/features/assistant/`):
  - `assistant-run` — оркестратор с инкрементальной записью прогресса (`stt → validation → saving → done`), `withDbRetry` и финальной транзакцией (статус `DONE` + добавление в `assistant_context` с окном 20 записей).
  - `voice-run` — STT через OpenRouter (аудио не сохраняется), вызов `observers.onTranscript` до проверки `hasLetters`, передача текста в ValidationRun.
  - `validation-run` — `Cleaner → Autofix (Validate ⇄ починка, с кешем матчей) → LLM Run (JSON diff + self-repair + guard) → DiffApply`.
  - `models/registry.ts` — единый реестр моделей и fallback-цепочек:
    - STT (`STT_CHAIN`): `openai/whisper-large-v3` (`deepinfra`) → `openai/whisper-large-v3` (`together`) → `openai/whisper-large-v3-turbo` (`deepinfra`).
    - LLM (`BASE_CASES.transcriptStep`): `deepseek-v4.1-flash-1017` → `Qwen-3.8-Max` → `kimi-k3.1-pro` (через ClaudeHub).
- **Схема БД и миграции** (`apps/api/src/shared/db/schema/`, `apps/api/drizzle/`):
  - Таблицы: `assistants`, `assistant_runs`, `assistant_context`, `prompts`, а также `tasks` с колонками `embedding vector(4096)`, `embedding_model`, `embedding_content_hash` и частичным индексом `tasks_missing_embedding_idx` (таблица `search_embeddings` удалена).
  - Миграции: `0000_spooky_venus.sql` (базовая схема), `0001_voice_step_v2.sql` (поля `source`, `stage`, `costs`, удаление `updated_at` и `assistant_costs`), `0002_slim_pipeline_data.sql` (упрощение `costs` до `number | null` по этапам и `pipeline_stats` до массивов кодов ошибок `string[]`), `0010_tasks_embedding.sql` (`tasks.embedding vector(4096)` без HNSW + частичный B-tree индекс), `0011_drop_search_embeddings.sql` (удаление `search_embeddings` и `search_embedding_entity_type`).
- **Скрипты** (`apps/api/src/scripts/`): `migrate.ts`, `seed.ts` (добавляет `main`-ассистента, управляемые промпты `voice_validation`, `assistant_router`, `agent_handlers_base`, `agent_task_create`, `agent_reminder_create`, `agent_reminder_rules`), `verify-seed.ts`, `update-voice-validation-prompt.ts`.
- **Тесты** (`apps/api/tests/`): 20 Vitest-файлов (`assistant-run-persistence`, `assistant-runs-repository`, `assistant-settings`, `billing`, `claudehub-llm`, `cleaner`, `command-run`, `command-run-validator`, `diff-llm`, `finalization`, `phase1-hierarchy-and-confirm`, `reminder-create`, `reminders`, `retry-window`, `seed-prompt`, `stt-fallback`, `task-embeddings-and-search`, `transcript-guard`, `validate`, `voice-run`).

### Фронтенд (`apps/web`)

- **Каркас и FSD-слои:** `app`, `views`, `widgets`, `features`, `entities`, `shared`. Мобильная оболочка `AppShell` (`max-w-[430px]`) с `ScreenHeader`, `BottomNav` и `QuickActionsSheet`.
- **Нижняя навигация** (`shared/config/navigation.ts`): `Задачи` (`/tasks`) · `Проекты` (`/projects`) · **`Агент`** (`/agent`, по центру) · `Контент` (`/content`) · `Настройки` (`/settings`).
- **Маршруты** (`apps/web/src/app/`):
  - `/` (редирект на `/agent`), `/agent` (голос/текст, быстрые действия, фоновая обработка и скрываемые результаты),
  - `/tasks` (динамические задачи: сегодня / завтра / просрочено), `/tasks/new`, `/tasks/[id]`,
  - `/projects`, `/projects/new`, `/projects/[id]`,
  - `/content`, `/content/generate`, `/content/posts/[id]`, `/content/posts/[id]/versions`, `/content/sources`,
  - `/settings` и подстраницы (`profile`, `ai`, `notifications`, `storage`, `balance`, `bot-commands`, `audit`).
- **Подключено к реальному API:**
  - `/agent` — реальный `MediaRecorder` (`features/voice-recording`), отправка голоса/текста (`202 Accepted`), глобальный `useAssistantRunStore` (`localStorage`, ключ `ai-assistant:agent-runs:v1`) с поллингом только при наличии `PROCESSING`, синяя точка на табе и защита от ухода во время активной записи ([`FrontendRefactorV1.md`](FrontendRefactorV1/feature/FrontendRefactorV1.md)).
  - `/settings/ai` (через `features/assistant-models` и `app/api/assistant/models/route.ts`) — отображение конфигурации моделей.
  - `/settings/audit` — персистентный `useAuditStore` (`localStorage`, ключ `ai-assistant:audit-history:v1`) с ленивой дозагрузкой из `GET /api/assistant/runs/history` при открытии страницы ([`AsistantRunConnect.md`](AsistantRunConnect/feature/AsistantRunConnect.md)).
- **Пока только UI + клиентские Zustand-сторы (без бэкенда и без персистентности):**
  - `entities/`: `task`, `project`, `marketing`, `billing`, `settings`.
  - `features/`: `content-generation`, `marketing-ideas`, `post-editor`, `project-entries`, `project-form`, `sources`, `task-form`.
- **Удалено относительно старых док:** `apps/web/src/mock`, `apps/web/public`, `features/voice-draft-review` больше не существуют.

### Что ещё не реализовано (из `MainPlan.md`)

- Telegram-бот, webhook, проверка `initData` и allowlist одного пользователя.
- Главный AI-оркестратор (intent classification, proposals, уточнения, подтверждения).
- Бэкенд и таблицы БД для проектов, задач, файлов/вложений, проектного RAG (FTS + vectors + RRF + rerank), маркетинга, уведомлений, аудита и настроек.
- Фоновый worker, очереди, напоминания, ежедневные сводки, парсинг Telegram (MTProto) / MAX / сайтов.
- Генерация публикаций и изображений на сервере.

---

## 3. Что стоит обновить в доках в первую очередь

1. Актуализировать [`VoiceStepV2.md`](transcript-agent/feature/VoiceStepV2.md) и [`VoiceStep.md`](transcript-agent/feature/VoiceStep.md) под фактическую схему после `0002_slim_pipeline_data.sql` (`costs`: `number | null`, `pipeline_stats`: `string[]`) и автосид `voice_validation` v2.
2. Пометить [`voice-step-v2-plan.md`](transcript-agent/plan/voice-step-v2-plan.md) как реализованный (как сделано в `transcript-step-plan.md`).
3. Обновить [`MAIN_FRONTEND_VISION.md`](frontend/MAIN_FRONTEND_VISION.md): убрать разделы про `src/mock` и `voice-draft-review`, описать реальный `MediaRecorder` и интеграцию с `apps/api`.
4. Синхронизировать [`docs/README.md`](README.md), [`docs/transcript-agent/README.md`](transcript-agent/README.md), [`docs/transcript-agent/refactoring/README.md`](transcript-agent/refactoring/README.md) и пометку о версии/сиде в [`VoiceValidation.md`](Prompt/VoiceValidation.md).
