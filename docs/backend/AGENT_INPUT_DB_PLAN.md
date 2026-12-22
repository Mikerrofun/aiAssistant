# План среза 1: приём голоса и текста → готовый транскрипт → БД

Статус: **черновик на согласование**, реализация не начата.

Опирается на `docs/MainPlan.md` и `docs/frontend/FRONTEND.md`.

## 1. Что делаем в этом срезе

Цепочка:

```
голос (Mini App) ──► Groq Whisper (whisper-large-v3)
                        │
                        ▼
             валидация / нормализация текста
                        │
                        ▼
          LLM-чистка маленькой моделью (промпт из БД)
                        │
                        ▼
   финальный текст ──► assistant_runs (история, несгораемая)
                   └─► assistant_context (окно из 20 последних записей)
                   └─► Mini App: результат + история транскриптов
```

Срез — только «приёмка»: получить голос (или текст), превратить его в нормальный
готовый текст и сохранить. Разбор текста агентом, задачи, предложения и
подтверждения — следующий этап, здесь их нет.

### В срезе

- Drizzle-схема и первая миграция: `prompts`, `prompt_versions`, `assistant_runs`, `assistant_context`.
- Сид стартового промпта очистки транскрипта в `prompts`.
- Серверный приём: Whisper → нормализация → LLM-чистка → запись run → обновление контекста.
- Реальная запись голоса в Mini App (сейчас в `use-voice-recorder.ts` только таймер-заглушка),
  загрузка аудио на сервер, экран результата и история транскриптов из БД.
- Простая вкладка текстового ввода на том же экране (`/voice`): тот же путь, но без Whisper и LLM-чистки.
- Удаление моков (`src/mock`, `public/mock`) и старого черновика задач (`voiceDraft`) — он относился к будущему агенту.

### Не в срезе

- Telegram-бот и webhook, проверка `initData` и allowlist (этап 2 по MainPlan).
- Основной агент: разбор текста на задачи/проекты, предложения изменений, подтверждения, действия.
  Поля под это в схеме заложены (`prompt_versions`, `assistant_runs.prompt_version_id`), но не используются.
- Доменные таблицы tasks / projects / marketing / audit и т. д.
- Хранение аудио (ни на диске, ни в БД), сегменты и таймкоды расшифровки.
- Cron-очистка контекста: окно ограничено 20 записями и чистится лениво при добавлении.
- UI редактирования промптов (пока — сид/БД).

## 2. Схема БД

PostgreSQL 13+ (нужен `gen_random_uuid()`). Все временные метки — `timestamptz`, UTC.
Первичные ключи — `uuid`. Имена таблиц в snake_case, в коде Drizzle — camelCase-поля.

### Обзор

| Таблица | Назначение | Особенность |
|---|---|---|
| `prompts` | все промпты проекта: очистка транскрипта, будущие генерации, изображения и т. д. | key + name + text |
| `prompt_versions` | версии основного промпта ассистента (который будет разбирать транскрипт) | в срезе 1 создаётся пустой |
| `assistant_runs` | несгораемая история готовых входов пользователя (финальный транскрипт) | soft delete + восстановление |
| `assistant_context` | кратковременное окно контекста | одна строка, JSONB, максимум 20 записей |

### `prompts`

| Поле | Тип | Ограничения | Комментарий |
|---|---|---|---|
| `id` | uuid | PK, default random | |
| `key` | text | NOT NULL, UNIQUE | машинный ключ: `transcript_cleanup`, позже `assistant_main`, `post_generation`, `image_generation`… |
| `name` | text | NOT NULL | человеческое название |
| `text` | text | NOT NULL | текст промпта |
| `created_at` | timestamptz | NOT NULL, default now() | |
| `updated_at` | timestamptz | NOT NULL, default now() | |

### `prompt_versions`

Версии **основного промпта ассистента** (будущий разбор транскрипта). Промпты
утилит (например, очистка) живут только в `prompts`.

| Поле | Тип | Ограничения | Комментарий |
|---|---|---|---|
| `id` | uuid | PK, default random | на него будет ссылаться run |
| `prompt_id` | uuid | NOT NULL, FK → `prompts.id`, ON DELETE CASCADE | |
| `version` | integer | NOT NULL | номер версии в рамках промпта |
| `text` | text | NOT NULL | текст этой версии |
| `created_at` | timestamptz | NOT NULL, default now() | |

Ограничение: UNIQUE `(prompt_id, version)`.

### `assistant_runs`

Несгораемая запись того, что пришло от пользователя, уже в готовом виде: финальный
транскрипт после Whisper, валидации и LLM-чистки. Сырой выход Whisper не храним.
Записи не удаляются физически: только `deleted_at` (soft delete), восстановление —
снятием `deleted_at`.

| Поле | Тип | Ограничения | Комментарий |
|---|---|---|---|
| `id` | uuid | PK, default random | |
| `status` | enum `assistant_run_status` | NOT NULL | `PROCESSING` / `READY` / `FAILED` |
| `source` | enum `assistant_input_source` | NOT NULL | `VOICE` / `TEXT` |
| `channel` | enum `assistant_channel` | NOT NULL | `TELEGRAM_MINI_APP` / `TELEGRAM_BOT` |
| `transcript` | text | NULL | готовый текст; заполнен у `READY` |
| `content_hash` | text | NULL | sha256 финального текста (hex) |
| `duration_ms` | integer | NULL | длительность записи (для `VOICE`) |
| `stt_model` | text | NULL | например `whisper-large-v3` |
| `cleanup_model` | text | NULL | модель, чистившая текст; NULL при фолбэке |
| `cleanup_fallback` | boolean | NOT NULL, default false | true — LLM-чистка не удалась, сохранили нормализованный текст Whisper |
| `error` | text | NULL | безопасное короткое описание ошибки для `FAILED` |
| `prompt_version_id` | uuid | NULL, FK → `prompt_versions.id` | версия основного промпта ассистента; заполнится на этапе агента |
| `created_at` | timestamptz | NOT NULL, default now() | |
| `updated_at` | timestamptz | NOT NULL, default now() | |
| `deleted_at` | timestamptz | NULL | soft delete |

Индексы: `(created_at DESC)`, `(status)`, `(content_hash)`, `(deleted_at)`.

Почему `content_hash`: контроль дублей и будущая идемпотентность (повторная доставка
из webhook бота, двойной тап в Mini App), плюс быстрый поиск совпадений.
Уникальность по хэшу не навязываем: пользователь вправе повторить одну и ту же фразу.

### `assistant_context`

Одна строка на весь диалог (приложение однопользовательское, `user_id` пока не нужен).
Окно хранит только дату и текст последних записей.

| Поле | Тип | Ограничения | Комментарий |
|---|---|---|---|
| `id` | smallint | PK, default 1, CHECK (`id = 1`) | singleton-строка |
| `entries` | jsonb | NOT NULL, default `'[]'` | массив `{ "at": ISO-8601 UTC, "text": "..." }`, не больше 20 элементов |
| `updated_at` | timestamptz | NOT NULL, default now() | |

Правило хранения: при добавлении новой записи в конец массива оставляем только
последние 20 (`entries.slice(-20)`), старые отбрасываются тут же — отдельный крон
не нужен. Чтение окна для агента — следующий этап; в этом срезе оно только пополняется.

### Связи

```
prompts 1 ─── N prompt_versions
prompt_versions 1 ─── N assistant_runs   (nullable, заработает на этапе агента)
assistant_context                        (без связей, singleton)
```

## 3. Пайплайн

### 3.1 Голос (Mini App)

1. `/voice`: пользователь нажимает «Начать запись» → `getUserMedia({ audio: true })`.
   Если доступ запрещён или микрофона нет — понятная ошибка и кнопка повтора.
2. Запись через `MediaRecorder`. Формат выбирается из поддерживаемых по приоритету:
   `audio/webm;codecs=opus` → `audio/ogg;codecs=opus` → `audio/mp4`.
   Пауза/продолжение/отмена работают как сейчас в UI.
3. Лимиты на клиенте и сервере: длительность ≤ 5 минут, размер ≤ 20 МБ.
4. «Стоп» → `POST /api/voice/transcriptions` (`multipart/form-data`: поле `audio`, поля `durationMs`).
5. Route handler проверяет запрос (файл есть, MIME из allowlist, размер, длительность)
   и передаёт в use case `acceptVoiceInput`.
6. Use case:
   1. `INSERT assistant_runs` — `status = PROCESSING`, `source = VOICE`,
      `channel = TELEGRAM_MINI_APP`, `duration_ms`.
   2. Groq Speech-to-Text: `whisper-large-v3`, `language=ru`, `response_format=json`,
      аудио уходит буфером из памяти (без записи на диск). Таймаут ~60 с, один повтор
      на сетевой сбой/429/5xx. Ошибка → `FAILED` + `error`, клиенту 502.
   3. Нормализация текста: `trim`, схлопывание пробелов. Пустой/слишком короткий
      результат → `FAILED` («не удалось распознать речь»), клиенту 422.
   4. LLM-чистка: промпт `transcript_cleanup` читается из `prompts`; маленькая модель
      через Vercel AI Gateway (AI SDK `generateText`), таймаут ~20 с, один повтор.
      На вход — нормализованный текст Whisper, на выход — только очищенный текст.
      Если LLM не ответил или вернул мусор — **фолбэк**: сохраняем нормализованный
      текст Whisper, `cleanup_fallback = true`, `cleanup_model = null`. Диктовка не теряется.
   5. Финальная проверка, `content_hash = sha256(transcript)`.
   6. `UPDATE assistant_runs`: `status = READY`, `transcript`, `content_hash`,
      `cleanup_model`, `updated_at = now()`. Если фолбэк — `cleanup_fallback = true`.
   7. В той же транзакции — добавить запись в `assistant_context`:
      `{ at: ISO-8601 UTC, text: transcript }`, обрезать до 20 последних
      (SELECT … FOR UPDATE по строке `id = 1`, при отсутствии — INSERT).
   8. Ответ: `{ id, transcript, createdAt, cleanupFallback }`.
7. UI: состояние «Распознаём…» на `/voice`; при успехе — переход на
   `/voice/review?runId=<id>`; при ошибке — сообщение и кнопка «Записать заново».

Если промпт `transcript_cleanup` не найден в БД — это ошибка конфигурации:
run помечается `FAILED` с понятной причиной, а не тихо подставляется запасной текст.

### 3.2 Текст

`POST /api/assistant/text-inputs` (JSON `{ text }`) → use case `acceptTextInput`:
`INSERT assistant_runs` (`source = TEXT`, `status = PROCESSING`) → нормализация
(trim, схлопывание пробелов, лимит длины ~10 000 символов) → `READY` +
`content_hash` + обновление контекста. Whisper и LLM-чистка не вызываются.

В UI на `/voice` — переключатель «Голос / Текст»: textarea и кнопка отправки.
После отправки — тот же экран результата.

### 3.3 Контекст

- Пополняется только успешными (`READY`) записями — голосом и текстом.
- Формат элемента: `{ "at": "2026-12-22T19:00:00.000Z", "text": "..." }`.
- В окне всегда не больше 20 последних записей; чистка ленивая, при добавлении.
- Пустые/`FAILED` записи в контекст не попадают.

### 3.4 Статусы и ошибки

| Ситуация | `status` в БД | Ответ API | Что видит пользователь |
|---|---|---|---|
| Успех | `READY` | 200, транскрипт | Готовый текст + запись в истории |
| LLM-чистка упала | `READY`, `cleanup_fallback = true` | 200, текст Whisper | Текст, без акцента на сбое |
| Whisper упал | `FAILED` | 502 | «Не удалось распознать, попробуйте ещё раз» |
| Пустая расшифровка / пустой текст | `FAILED` | 422 | «Не удалось распознать речь» |
| Файл не прошёл валидацию | запись не создаётся | 400 | «Слишком длинная запись» / «Неподдерживаемый формат» |
| Нет промпта / нет БД | `FAILED` или 500 | 500 | «Сервис временно недоступен» |

Записи `FAILED` в историю на экране не выводятся (история = `status = READY AND deleted_at IS NULL`).

## 4. Промпт очистки (сид)

В `prompts` сидируется запись:

- `key`: `transcript_cleanup`
- `name`: «Очистка транскрипта голоса»
- `text` (черновик):

```
Ты — редактор расшифровки голосового сообщения на русском языке.
Твоя задача — превратить сырой текст распознавания речи в аккуратный текст, не меняя смысла.

Правила:
- расставь знаки препинания и заглавные буквы;
- убери слова-паразиты, повторы и обрывки вроде «э-э», «ну», «вот», «как бы», если они не несут смысла;
- исправь очевидные ошибки распознавания по контексту;
- не пересказывай, не сокращай и не дополняй содержание, не добавляй выводов;
- сохрани разговорные формулировки пользователя и все факты: названия, имена, числа, даты, сроки;
- если в тексте перечислены несколько задач, сохрани их как отдельные предложения.

Верни только итоговый текст без пояснений и кавычек.
```

Сид идемпотентный: `INSERT … ON CONFLICT (key) DO NOTHING`, чтобы не затирать
локальные правки промпта в БД. Запуск — `pnpm db:seed`.

## 5. Серверные модули и файлы

Структура — по слоям из MainPlan: `app/` — только маршруты, логика — в `server/modules`,
доступ к данным — в `server/db/repositories`, внешние API — в `server/integrations`.

### Новые файлы

- `drizzle.config.ts` — конфиг drizzle-kit (`dialect: postgresql`, `schema: src/server/db/schema/index.ts`, `out: ./drizzle`, `dbCredentials.url = DATABASE_URL`).
- `drizzle/` — сгенерированные SQL-миграции (коммитим).
- `src/server/db/index.ts` — пул `pg` + `drizzle(pool, { schema })`, singleton на `globalThis` для dev-HMR.
- `src/server/db/schema/index.ts` — реэкспорт схем.
- `src/server/db/schema/prompts.ts` — `prompts`, `prompt_versions`.
- `src/server/db/schema/assistant.ts` — enum'ы, `assistant_runs`, `assistant_context`.
- `src/server/db/repositories/prompts.ts` — `getPromptByKey`, `upsertPrompt`.
- `src/server/db/repositories/assistant-runs.ts` — `createProcessingRun`, `markRunReady`, `markRunFailed`, `listReadyRuns`, `getRunById`, `softDeleteRun`, `restoreRun`.
- `src/server/db/repositories/assistant-context.ts` — `appendContextEntry`, `getContextEntries`.
- `src/server/db/seed.ts` — идемпотентный сид промпта.
- `src/server/integrations/ai/groq-stt.ts` — адаптер Groq Whisper (fetch + FormData, таймаут, ретрай).
- `src/server/integrations/ai/cleanup-model.ts` — вызов маленькой модели через AI Gateway (AI SDK).
- `src/server/modules/assistant/accept-voice-input.ts` — сценарий голоса.
- `src/server/modules/assistant/accept-text-input.ts` — сценарий текста.
- `src/server/modules/assistant/transcript-text.ts` — чистые функции: нормализация, обрезка контекста до 20, sha256 (покрываются тестами).
- `src/server/modules/assistant/index.ts` — публичный экспорт модуля.
- `src/app/api/voice/transcriptions/route.ts` — `POST`, `runtime = "nodejs"`.
- `src/app/api/assistant/text-inputs/route.ts` — `POST`, `runtime = "nodejs"`.
- `.env.example` — `DATABASE_URL`, `GROQ_API_KEY`, `AI_GATEWAY_API_KEY` (с комментарием, что в v0/Vercel Gateway-ключ не нужен).
- `src/views/voice-review/ui/voice-review-page.tsx` — переписывается под историю из БД (серверный компонент).
- `src/views/voice/ui/voice-page.tsx` — оркестрация записи/отправки/результата.

### Изменяемые файлы

- `package.json`:
  - dependencies: `drizzle-orm`, `pg`, `ai`;
  - devDependencies: `drizzle-kit`, `@types/pg`, `tsx`, `dotenv`, `vitest`;
  - scripts: `db:generate`, `db:migrate`, `db:seed`, `db:studio`, `test`.
- `src/features/voice-recording/model/use-voice-recorder.ts` — реальный `MediaRecorder`:
  состояния `idle | requesting | recording | paused | stopping | uploading | processing | error`;
  отдаёт `seconds`, `error`, `start()`, `togglePause()`, `stop()` (возвращает `Blob` + `durationMs`), `cancel()`.
- `src/features/voice-recording/model/types.ts` — типы состояний рекордера.
- `src/features/voice-recording/ui/voice-recorder.tsx`, `recorder-card.tsx`, `recorder-controls.tsx` — старт по кнопке, состояния загрузки/обработки, ошибки.
- `src/features/voice-recording/index.ts` — экспорты.
- `src/app/voice/review/page.tsx` — серверная страница, читает `runId` из `searchParams` (в Next 16 — `await searchParams`) и данные из репозитория.
- `src/widgets/app-shell/ui/app-shell.tsx` — убрать `installMockData()`.

### Удаляем

- `src/mock/**` и `public/mock/**`.
- `src/features/voice-draft-review/**` — черновик задач заменяется историей транскриптов.
- `VoiceDraftTask` в `src/entities/task/model/types.ts` и voice-draft поля/методы
  (`voiceDraft`, `voiceRecordingSeconds`, `resetVoiceDraft`, `updateVoiceDraft`,
  `confirmVoiceDraft`) в `src/entities/task/model/store.ts`.

Моки используются только в `app-shell` (`installMockData`), других импортов `@/mock`
в `src/` нет. После удаления остальные разделы показывают пустые состояния — это ок.

## 6. Фронтенд (Mini App)

### `/voice`

- Экран записи: кнопка «Начать запись» → разрешение микрофона → `MediaRecorder` → таймер, пауза, «Стоп», «Отмена».
- Переключатель «Голос / Текст»: textarea + кнопка отправки.
- Состояния: `requesting` (ждём разрешение), `recording`, `paused`, `processing` («Распознаём…»), `error`.
- При успехе — `router.push("/voice/review?runId=<id>")`.
- Ошибки показываются через существующие визуальные примитивы (`InfoNote`/сообщение в карточке).

### `/voice/review`

- Серверный компонент: берёт `run` (`?runId` или последний `READY`) и историю
  (`listReadyRuns`, до 50, сортировка по `created_at DESC`).
- Верхний блок — карточка выбранного транскрипта: текст, дата/время, метка «Голос»/«Текст».
- Ниже — список истории: дата/время + текст (полный, с переносом).
- Пустое состояние — если записей ещё нет.
- Никаких кнопок редактирования: транскрипт фиксируется как есть.

### Визуальный стиль

Не меняется: используются текущие токены и компоненты Mini App.

## 7. Окружение и локальный запуск

### Переменные

`.env.example`:

```
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/ai_assistant
GROQ_API_KEY=
# Локально — если вызываете AI Gateway вне v0/Vercel; в v0 и на Vercel не нужен
AI_GATEWAY_API_KEY=
```

Секреты не попадают в клиент и в репозиторий (`.env*` уже в `.gitignore`).
В v0 БД не поднимаем и реальную базу к проекту не подключаем — миграции и запуск вы делаете локально.

### Порядок локального запуска

```bash
pnpm install
pnpm db:generate     # сгенерировать миграцию по схеме
pnpm db:migrate      # применить к локальному Postgres
pnpm db:seed         # вставить промпт transcript_cleanup
pnpm dev
```

Требуется локальный PostgreSQL 13+ и заполненный `.env`.

## 8. Проверка и критерии готовности

- `pnpm typecheck` без ошибок.
- `pnpm db:generate` создаёт миграцию, `pnpm db:migrate` применяется на локальном Postgres без ошибок.
- `pnpm db:seed` повторно запускается идемпотентно.
- Примеры в `drizzle/meta` и SQL-миграция просмотрены вручную.
- Юнит-тесты (`vitest`) на чистые функции: нормализация текста, обрезка окна контекста до 20, стабильность `content_hash`.
- Ручной сценарий (локально):
  1. `/voice` → запись → «Стоп» → «Распознаём…» → переход на `/voice/review?runId=…` → виден готовый текст.
  2. В `assistant_runs` запись `READY`, `source = VOICE`, заполнены `transcript`, `content_hash`, `stt_model`, `cleanup_model`.
  3. В `assistant_context` в `entries` появилась запись `{ at, text }`.
  4. Ещё 20 диктовок → в `entries` ровно 20 последних.
  5. Текст через вкладку «Текст» → `source = TEXT`, без Whisper.
  6. Сбой LLM-чистки (например, недоступный Gateway) → запись `READY` с `cleanup_fallback = true` и текстом Whisper.
  7. Отказ микрофона → понятная ошибка, приложение не падает.
- В `src/` не осталось импортов `@/mock`, `voiceDraft`, `installMockData`.

## 9. Порядок работ

1. Зависимости, `drizzle.config.ts`, `.env.example`.
2. Схема Drizzle + миграция + сид промпта.
3. Репозитории (`assistant-runs`, `assistant-context`, `prompts`).
4. Адаптер Groq Whisper + LLM-чистка через Gateway + сервисы `acceptVoiceInput` / `acceptTextInput`.
5. Route handlers.
6. Фронт: реальный `MediaRecorder`, вкладка текста, страница истории транскриптов.
7. Удаление моков и старого `voice-draft-review` / `voiceDraft`.
8. Проверка: `typecheck`, тесты, ручной сценарий; коммит в рабочую ветку и PR.

## 10. Решения по умолчанию — подтвердить перед реализацией

1. **LLM-чистка** — через Vercel AI Gateway (AI SDK) маленькой моделью из актуального каталога.
   Альтернатива: Groq Chat Completions тем же ключом `GROQ_API_KEY` (один ключ для локального запуска).
2. **Текст в этом срезе** — вкладка «Текст» на `/voice` + отдельный endpoint; идёт без Whisper и LLM-чистки.
3. **`users` в срезе нет**: приложение однопользовательское, контекст — singleton-строка. `user_id` добавится вместе с Telegram-авторизацией.
4. **`prompt_versions`** создаётся пустой — версии основного промпта ассистента начнут заполняться на этапе агента.
5. **Фолбэк при сбое LLM-чистки** — сохраняем нормализованный текст Whisper с `cleanup_fallback = true`, а не теряем диктовку.
6. **Авторизация API в срезе не реализуется** (она в этапе 2 по MainPlan). До публичного деплоя эндпоинты приёма нужно закрыть проверкой Telegram `initData` и allowlist.
7. **Сырой выход Whisper не храним** — в истории только готовый текст после чистки.
8. **Драйвер БД** — `pg` (`drizzle-orm/node-postgres`), миграции через `drizzle-kit generate` + `migrate`.
