# Transcript agent — step plan 1: голос/текст → финальный транскрипт → Supabase

Статус: **реализовано, исходная спецификация**. Этот документ фиксирует первоначальный план до переноса в монорепо и смены конфигурации провайдеров; пути `server/` и примеры старых env-переменных ниже являются историческими и не описывают текущую структуру.
Актуальный источник истины по реализации, контрактам и настройкам — [`../feature/transcript-step.md`](../feature/transcript-step.md).
Раздел: `docs/transcript-agent/` — только transcript agent (приём голоса/текста и финализация транскрипта), не весь ассистент.
Опирается на `docs/MainPlan.md`, `docs/frontend/MAIN_FRONTEND_VISION.md` и исходное описание пайплайна Cleanup → Autofix → Validate → LLM.

## 0. Главное по сравнению с прошлой версией

- Бэкенд — **отдельная папка `server/`** в корне репозитория со своим `package.json`, `tsconfig.json`, миграциями и тестами. `src/` — это только фронтенд Next.js; серверный код туда не добавляется.
- Внутри `server/` — ПО принципу fsd ниже пример там разделение как в fsd shared/libs и все в этом роде + разные подмодули в нашем случае отдельный этап и там разные подмодули проекта: его оркестратор , типы все вынесены , конфиги для этого этапа и все в этом роде. 
src
  app
  bot
  config
  core
  cron
  db
  entities
  features
  generated
  prompts
  repositories
  schemas
  scripts
  services
  shared
tests

- Этап называется **`features/voice-input`**: внутри основной оркестратор и подмодули `cleaner` → `autofix` → `llm` → `diff` → `finalize`, после чего результат сохраняется в БД.
- БД — **Supabase (Postgres)**. Строка подключения уже приходит из окружения проекта: `DATABASE_URL` (`process.env.DATABASE_URL`), локально — из корневого `.env.development.local`. Сервер читает её напрямую, отдельная настройка не требуется; полный набор переменных и ключей — в `server/.env.example`.
- **Модели не зашиты**: пользователь подключит свои. План задаёт только контракт адаптеров (Whisper-совместимый STT и OpenAI-совместимый LLM), параметры берутся из env.
- Общий **`withRetry`** в `server/src/shared/lib/retry.ts`: 3 попытки, пауза 1 секунда. Обязательно используется для всех запросов к моделям (Whisper и маленькая LLM) и для любых других повторяемых операций.
- LLM-этап: если ответ модели не прошёл проверку (не JSON, не прошёл схему, правки не применимы к тексту), **ошибка возвращается модели** (self-repair), до 3 обращений.
- Фронтенд: реальная запись голоса, полное удаление моков, после записи на экране — **финальный транскрипт** (прошедший все проверки), не задача. Задачу здесь будет выводить основной агент позже.

## 1. Цель и границы среза

Срез — только приём входа: получить голос (или текст), довести его до чистого итогового текста, сохранить и показать. Разбор текста агентом (задачи, проекты, proposals) — следующий этап.

```text
Фронтенд (src/, Next.js)                     server/ (Node + TypeScript + Fastify)                  Supabase (Postgres)
/voice ──POST /api/voice/transcriptions──►  acceptVoiceInput ──► Whisper ─┐
/voice ──POST /api/assistant/text-inputs─►  acceptTextInput ─────────────┤
                                                                          ▼
                                                  оркестратор: Cleanup → Autofix (Validate ⇄ fix) → LLM (self-repair) → Diff → Finalize
                                                                          │
                                                                          ▼
                                                  assistant_runs (DONE | FAILED) + assistant_context (окно ≤ 20)
/voice/review ◄──GET /api/assistant/runs[/:id]──  репозитории ◄───────────┘
```

### В срезе

- `server/` с нуля: HTTP-сервер, конфиг, Drizzle-схема, миграции, сид, репозитории.
- Пайплайн финализации как отдельные модули с чистым ядром (Cleaner, Validate, Autofix, LLM, Diff, Finalize).
- Приём голоса (Whisper-совместимый STT) и текста (тот же пайплайн без STT), запись run + контекст в Supabase.
- Общий `withRetry` и self-repair цикл для LLM.
- Фронтенд: реальный `MediaRecorder`, API-клиент, экран результата и история; удаление моков.
- `server/.env.example` со всеми нужными ключами и `NEXT_PUBLIC_API_URL` для фронта.

### Не в срезе

- Telegram-бот, webhook, проверка `initData` и allowlist. До публичного деплоя эндпоинты закрываются авторизацией (этап 2 MainPlan).
- Основной агент (разбор текста, инструменты, proposals, задачи/проекты). Поля `assistants.prompt_version` и `assistants.tools` — задел, в срезе не используются.
- Доменные таблицы tasks / projects / marketing / audit.
- Хранение аудио (на диске или в Storage), таймкоды, сегменты.
- История версий текстов промптов, UI редактирования промптов, ручное редактирование транскриптов.
- Хранение источника/канала, длительности и модели STT.

## 2. Структура `server/`

```text
server/
  package.json                  # собственные зависимости и скрипты (dev, start, typecheck, test, db:*)
  tsconfig.json                 # strict, alias @/* → src/*
  drizzle.config.ts             # schema: ./src/shared/db/schema/index.ts, out: ./drizzle
  .env.example                  # все нужные переменные (см. §9)
  drizzle/                      # SQL-миграции от drizzle-kit (коммитятся)
  src/
    app/                        # HTTP-слой: только транспорт
      index.ts                  # точка входа: createApp().listen(PORT)
      app.ts                    # регистрация CORS, multipart, роутов, error handler
      routes/
        voice.routes.ts         # POST /api/voice/transcriptions
        text.routes.ts          # POST /api/assistant/text-inputs
        runs.routes.ts          # GET /api/assistant/runs, GET /api/assistant/runs/:id
    features/
      voice-input/              # этап приёма: голос/текст → финальный транскрипт → БД
        index.ts                # acceptVoiceInput, acceptTextInput
        model/
          orchestrator.ts       # ОСНОВНОЙ ОРКЕСТРАТОР: runFinalization(rawText, deps)
          accept-voice-input.ts # use case: run → Whisper → оркестратор → сохранение
          accept-text-input.ts  # use case: run → оркестратор → сохранение (без Whisper)
          persist-run.ts        # сохранение DONE-прогона + запись в контекст (одна транзакция)
          types.ts              # FinalizationResult, PipelineStats, ошибки
          config.ts             # лимиты входа, имена промптов, константы пайплайна
        lib/
          cleaner/              # этап 1: детерминированная чистка
            index.ts            # runCleanup(text)
            mechanical.ts
            file-artifacts.ts
            defects.ts
            speech.ts
            speech-fillers.ts   # словари паразитов (единый источник для cleaner и validate)
            rules.ts            # реестр CLEANUP_RULES (строгий порядок применения)
            helpers.ts          # защита URL/e-mail/доменов, токенизация
          autofix/              # этап 2: Validate ⇄ починка
            index.ts            # runAutofix(text, sourceLength)
            validate.ts         # критерии V1–V20, V22
            criterion-rules.ts  # CRITERION_RULES: критерий → правила cleaner
          llm/                  # этап 3: маленькая модель + self-repair
            index.ts            # runLlmCleanup({ text, prompt, callModel, config })
            schema.ts           # Zod-схема ответа и человекочитаемые ошибки
            check-response.ts   # парсинг JSON + схема + применимость правок
            repair-message.ts   # текст сообщения с ошибками для модели
          diff/                 # этап 4: применение правок
            apply-edits.ts      # applyReplaceEdits(text, edits)
          finalize/             # этап 5: итог
            finalize-transcript.ts
            stats.ts
            hash.ts             # sha256 → hex
    entities/                   # сущности и доступ к данным
      assistant/
        model/types.ts
        api/assistants.repository.ts
      prompt/
        model/types.ts
        api/prompts.repository.ts
      assistant-run/
        model/types.ts
        api/assistant-runs.repository.ts
      assistant-context/
        model/types.ts
        model/window.ts     # чистая функция: какие id оставить в окне 20
        api/assistant-context.repository.ts
    integrations/               # адаптеры внешних API
      stt/
        config.ts
        whisper-stt.ts          # transcribeAudio({ audio, mimeType })
      llm/
        config.ts
        openai-compatible-llm.ts # chatCompletion({ messages, ... })
    shared/
      lib/
        retry.ts                # withRetry() — общий ретрай всего сервера(тоесть полностью компонент не в этапе transcript step)
        env.ts                  # ленивое чтение и проверка env
        errors.ts               # AppError, ConfigError, TranscriptPipelineError
      db/
        client.ts               # pg.Pool + drizzle(pool, { schema })
        schema/
          index.ts
          prompts.ts
          assistant.ts
        seed.ts                 # идемпотентный сид
```

Правила слоёв:

- `app/` только разбирает запрос, проверяет лимиты и вызывает use case; никакого SQL и пайплайна.
- `features/*` содержит сценарии; чистая логика (`cleaner`, `autofix/validate`, `diff`, `window`) не зависит от БД, сети и HTTP — тестируется без моков инфраструктуры.
- `entities/*` — репозитории Drizzle: только запросы к своим таблицам, без пайплайна и HTTP.
- `integrations/*` — обёртки внешних API; домен не знает деталей провайдера. Внутри каждого адаптера сетевой вызов обёрнут в `withRetry`.
- `shared/lib/env.ts` читает env лениво (функции `getDatabaseUrl()` → `process.env.DATABASE_URL`, `getSttConfig()`, `getLlmConfig()`), чтобы импорт модулей и запуск без ключей не падал. В dev-скрипте `server` подгружается корневой `.env.development.local` (через `--env-file`/`dotenv`), в проде переменные приходят из окружения Vercel; свои `.env`-файлы в `server/` для этого не нужны.
- Зависимости направлены вниз: `app → features → entities → shared`, `features → integrations`. Обратные импорты запрещены.
- Фронтенд `src/` не импортирует `server/`; общение только по HTTP через `NEXT_PUBLIC_API_URL`.

## 3. Оркестратор и пайплайн финализации

Модуль: `server/src/features/voice-input/`. Вход — `rawText` (`text_before`, неизменяемая строка). Выход — `textAfter`, `llmDiff`, `promptVersion`, `stats`. Промежуточные тексты этапов в БД не сохраняются — только итог и `pipeline_stats`.

### 3.1. `orchestrator.ts` — основной оркестратор

Порядок строгий:

1. `cleanup = runCleanup(rawText)` — детерминированная чистка (§3.2).
2. `autofix = runAutofix(cleanup.text, rawText.length)` — цикл Validate ⇄ починка (§3.4).
3. Если в `autofix.validation` осталось нарушение V16 (в тексте нет букв) — LLM не вызывается, результат `outcome: "empty_text"`.
4. Загрузка промпта `transcript_cleanup` (`getPromptByName`). Нет строки → исключение `TranscriptPipelineError("prompt_not_configured")`, фолбэка нет.
5. `llm = await runLlmCleanup({ text: autofix.text, prompt, callModel })` — модель возвращает только правки `input` → `replace`; внутри transport-retry и self-repair (§3.5).
6. Если модель вернула валидный список правок: `applied = applyReplaceEdits(autofix.text, edits)`.
   - итог непустой и содержит буквы → `textAfter = applied.text`;
   - итог пустой/без букв → откат к `autofix.text`, статус LLM `reverted` (`llm_emptied_text`), `llmDiff` сохраняем.
   Если валидного списка нет → `textAfter = autofix.text`, `llmDiff = null`, статус LLM `reverted`.
7. Сборка `stats` (§3.7) и возврат результата.

Скелет:

```ts
export async function runFinalization(
  rawText: string,
  deps: FinalizationDeps,
): Promise<FinalizationResult> {
  const cleanup = runCleanup(rawText);
  const autofix = runAutofix(cleanup.text, rawText.length);

  if (hasViolation(autofix.validation, "V16")) {
    return {
      outcome: "empty_text",
      textBefore: rawText,
      textAfter: autofix.text,
      llmDiff: null,
      promptVersion: null,
      stats: buildStats({ rawText, cleanup, autofix, llm: null, textAfter: autofix.text }),
    };
  }

  const prompt = await deps.prompts.getByName(PROMPT_NAMES.transcriptCleanup);
  if (!prompt) throw new TranscriptPipelineError("prompt_not_configured");

  const llm = await runLlmCleanup({
    text: autofix.text,
    promptText: prompt.text,
    callModel: deps.callModel,
  });

  const applied = llm.edits ? applyReplaceEdits(autofix.text, llm.edits) : null;
  const usable = applied !== null && hasLetters(applied.text);

  const textAfter = usable ? applied.text : autofix.text;
  const llmOutcome = !applied
    ? { status: "reverted", errorCode: llm.errorCode }
    : usable
      ? { status: "ok", errorCode: null }
      : { status: "reverted", errorCode: "llm_emptied_text" };

  return {
    outcome: "ok",
    textBefore: rawText,
    textAfter,
    llmDiff: llm.edits ?? null,
    promptVersion: prompt.fileVersion,
    stats: buildStats({ rawText, cleanup, autofix, llm: { ...llm, ...llmOutcome, skipped: applied?.skipped ?? [] }, textAfter }),
  };
}
```

### 3.2. Cleaner — как реализовать

`cleaner/rules.ts` объявляет `CLEANUP_RULES: CleanupRule[]` — плоский реестр в строгом порядке. Каждое правило:

```ts
type CleanupRule = { id: string; group: "mechanical" | "file" | "defects" | "speech"; apply: (text: string) => string };
```

`runCleanup(text)` последовательно применяет все правила; если текст правила изменился, пишет в `changedRules` пару `{ id, charsDelta }`. Возвращает `{ text, changedRules }`. Правила идемпотентны и не зависят от статистики. Порядок групп: mechanical → file-artifacts → defects → speech → финальная нормализация (`m-whitespace`, `m-blank-lines` повторно).

`cleaner/helpers.ts`:

- `isProtectedToken(word)` — URL (`https?://`, `www.`), e-mail, домены (`.ru`, `.com` и т. п.), пути — такие фрагменты не трогают правила про пунктуацию, слэши, гомоглифы, пробелы;
- токенизация по словам с сохранением позиций;
- работа с пунктуацией (списки знаков, границы предложений).

Для правил, которые ходят по всему тексту регулярками, сначала находим диапазоны защищённых токенов и пропускаем совпадения, пересекающие эти диапазоны.

#### A. Механика (`mechanical.ts`)

| ID | Что делает | Как работает |
|---|---|---|
| `m-eol-bom` | Убирает BOM, нормализует переносы | `\uFEFF` → `""`; `\r\n`/`\r` → `\n` |
| `m-html-tags` | Убирает HTML-теги, декодирует entities | блочные `<p>`, `<div>`, `<li>`, `<h1>–<h6>`, `<br>` → переносы строк; прочие теги — удалить; декодировать `&nbsp;`, `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#39;`, `&laquo;`, `&raquo;`, `&mdash;`, `&ndash;`, `&hellip;` |
| `m-invisible` | Убирает невидимые символы | zero-width `\u200B–\u200D`, `\u2060`, `\uFEFF`, `\u180E`, soft hyphen `\u00AD` → `""`; `\u00A0`, `\u202F`, `\u2007` → `" "` |
| `m-replacement-char` | Убирает символ замены | `\uFFFD` → `""` |
| `m-whitespace` | Нормализует пробелы в строках | серии пробелов и табов → один пробел; обрезать пробелы в начале/конце каждой строки |
| `m-blank-lines` | Ограничивает пустые строки | 3+ пустых строк подряд → максимум 2; убрать пустые строки в начале и конце текста |

#### B. Артефакты файлов (`file-artifacts.ts`)

Для диктовки срабатывают редко, но переносятся из исходного пайплайна.

| ID | Что делает | Как работает |
|---|---|---|
| `f-page-numbers` | Удаляет номера страниц | только **отдельная строка** целиком: `12`, `- 12 -`, `— 7 —`, `Стр. 42`, `Страница 15 из 40`, `Page 3`; регулярка на строку `^(?:[-—–]\s*)?(?:\d{1,4}|(?:стр(?:аница)?|page)\.?\s*\d{1,4}(?:\s*(?:из\|of)\s*\d{1,4})?)(?:\s*[-—–])?$` (без учёта регистра). Внутри фразы («прочитай страницу 15») не трогаем |
| `f-headers-footers` | Удаляет повторяющиеся колонтитулы | строки до 80 символов, встречающиеся ≥ 3 раз как целые строки; числа перед сравнением нормализуются в `#`; удаляются все вхождения |
| `f-dehyphenate` | Склеивает перенесённые слова | `([А-Яа-яЁёA-Za-z])-\n([а-яёa-z])` → склейка; если левая часть — короткая приставка/частица из списка (`по`, `из`, `во`, `со`, `ко`, `кто`, `что`, `где`, `как`, `какой`, `чей`, `то`, `либо`, `нибудь`, `таки`, `ка`, `де`, `с`), дефис сохраняется |
| `f-hard-wraps` | Склеивает жёсткие переносы внутри абзаца | включается только при `JOIN_HARD_WRAPS = true` (по умолчанию `false` для голоса и текста); не склеивает после `.!?:;…`, перед заглавной буквой и у маркеров списка (`-`, `•`, `1.`) |
| `f-toc-dots` | Убирает точки-заполнители оглавлений | `Раздел ........ 12` → `Раздел 12` (точки/многоточия ≥ 4 между текстом и номером) |

#### C. Дефекты речи/OCR (`defects.ts`)

| ID | Что делает | Как работает |
|---|---|---|
| `d-homoglyphs` | Исправляет латиницу в кириллице и наоборот | по словам-токенам (защищённые токены не трогаем): если в слове больше кириллицы — латинские гомоглифы (`a→а`, `e→е`, `o→о`, `p→р`, `c→с`, `x→х`, `y→у`, `k→к`, `m→м`, `t→т`, `h→н`, `b→в` и заглавные) → кириллица; если больше латиницы — наоборот. Чисто латинские слова (бренды, `API`) не трогаем |
| `d-glue` | Разделяет слипшиеся слова | на границе кириллица/латиница внутри токена вставляет пробел: `словоword` → `слово word` |
| `d-truncated` | Убирает обрезки слов | `пробле- проблема` → `проблема`; `какой- то` → `какой-то`; короткий обрывок в конце `сл-` (1–3 буквы) → `""` |
| `d-false-start-dash` | Убирает ложные старты с тире | `я хотел — нет, думаю` → `думаю`: только строчные обрывки до 3 слов; слова отмены: `нет`, `не`, `точнее`, `вернее`, `то есть` |
| `d-false-start-comma` | Убирает ложные старты с запятой | `в среду, нет, в четверг` → `в четверг`; логика как у тире, разделитель — запятая |
| `d-false-start-fragment` | Убирает обрывки с тире | `он был в чёр— в синей` → `он был в синей`; только строчные обрывки |
| `d-stutter` | Убирает заикание | `п-п-привет` → `привет`, `по-по-посмотрим` → `посмотрим`; минимум 2 буквы в повторяемом фрагменте, чтобы не съесть `э-э-э` (им занимаются speech-правила) |
| `d-repeated-words` | Убирает повторы слов | `да-да` → `да`, `вкусного-вкусного` → `вкусного`; `в в` → `в`, `забыл, да, забыл` → `забыл`; исключения: `очень-очень`, `чуть-чуть`, `еле-еле` |
| `d-ellipsis` | Убирает многоточия подвисаний | в начале `..., текст` → `текст`; после тире/многоточия `—,` → `—`, `…,` → `…`; внутри предложения `слово... ещё` → `слово, ещё`; если после многоточия повтор слова — удаляется |
| `d-hanging-prepositions` | Довешивает предлоги | последнее слово строки — предлог из списка `в`, `на`, `с`, `к`, `о`, `у`, `из`, `до`, `для`, `от`, `по`, `за`, `без`, `под`, `над`, `об`, `при`, `через`, `про`; следующая строка со строчной → склеить перенос, иначе удалить висячий предлог |
| `d-punct-space` | Пробелы вокруг пунктуации | `слово ,` → `слово,`; `слово,ещё` → `слово, ещё`; защищённые токены не трогаем |
| `d-slash-space` | Пробелы вокруг слэша | `и / или` → `и/или`; защищённые токены (URL, пути) не трогаем |
| `d-repeated-punct` | Повторы пунктуации | `,,` → `,`, `!!` → `!`, `??` → `?`, `....` → `...`, пустые скобки `()` → `""` |
| `d-empty-markers` | Удаляет строки-разделители | строки только из `- * • — _ =` (≥ 3 символов) → `""` |

#### D. Паразиты речи (`speech.ts` + словари `speech-fillers.ts`)(это будет даваться агенту но некоторые сможем и сами сделать а именно always )

Словарь — единый источник и для cleanup (`s-fillers-always`, `s-fillers-delimited`), и для валидатора (V11, V12).

- **ALWAYS** (удаляются везде): `эээ`, `э-э-э`, `э-э`, `ммм`, `эм`, `хм`, `гм`, `эх`, `ну-у-у`, `ну-у`, `вот`, `ааа`, `амм`, `ам`, `угу`, `ага`, `мгм`.
- **MULTIWORD ANYWHERE**: `как говорится`, `так сказать`, `скажем так`, `как бы`, `собственно говоря`, `короче говоря`, `прям скажем`, `к слову сказать`, `такой типа`, `ну просто`.
- **POSITIONAL** (только в границах: начало предложения, между запятыми, между тире, в конце фразы): `в общем-то`, `в общем`, `это самое`, `в принципе`, `по сути`, `по факту`, `в целом`, `на самом деле`, `грубо говоря`, `честно говоря`, `откровенно говоря`, `стало быть`, `короче`, `собственно`, `значит`, `блин`, `типа`, `слушай`, `понимаешь`, `знаешь`, `видишь ли`, `жесть`, `капец`, `пипец`, `прикинь`, `как его`, `походу`, `в смысле`, `наверное`, `честное слово`, `ну вот`, `ну`.
- **KEEP** (не удаляются, часто несут смысл): `то есть`, `например`, `кстати`, `вообще`, `просто`, `прям`, `прямо`.

| ID | Что делает | Как работает |
|---|---|---|
| `s-fillers-always` | Удаляет ALWAYS | `вот, думаю` → `думаю`, `эээ сделал` → `сделал`; удаляет вместе с запятой после себя |
| `s-fillers-delimited` | Удаляет POSITIONAL и MULTIWORD | начало: `Ну, пошли` → `Пошли`; между запятыми: `мы, типа, сделали` → `мы сделали`; между тире: `план — короче — готов` → `план — готов`; в конце: `сделано, да` → `сделано`; «ну» не удаляется в `ну и ладно` (союз) |
| `s-elongated` | Нормализует растягивания | `да-а-а` → `да`, `нууу` → `ну`, `даааа` → `да`; аббревиатуры (`СССР`) не трогать |
| `s-punct-fix` | Чинит пунктуацию после удаления | `, ,` → `,`; запятая в начале `, текст` → `текст`; регистр после точки `предложение. слово` → `предложение. Слово`; `И, текст` → `И текст` |

### 3.3. Validate — критерии (только чтение)

`validate(text, { sourceLength }) → ValidationReport`:

```ts
type ValidationViolation = { criterion: string; count: number; samples: string[]; fixable: boolean; severity: "error" | "warning" };
type ValidationReport = { ok: boolean; violations: ValidationViolation[] };
```

`ok = true`, если нет нарушений `severity: "error"`. `samples` — до 3 примеров длиной до 60 символов. Нумерация из исходного пайплайна, `V21` не используется.

| ID | Что проверяет | Как работает | Fixable | Severity |
|---|---|---|---|---|
| V1 | Нет HTML | `/<[^>\n]{0,200}>/` или entity `/&(?:[a-z]+|#\d+|#x[0-9a-f]+);/i` | да | error |
| V2 | Нет пробелов в конце строк | `/[ \t]+$/gm` | да | error |
| V3 | Нет пробелов в начале строк | `/^[ \t]+/gm` | да | error |
| V4 | Не больше 2 пустых строк подряд | `/\n{3,}/` | да | error |
| V5 | Нет двойных пробелов/табов | `/[ \t]{2,}/` | да | error |
| V6 | Нет символов замены | `/\uFFFD/` | да | error |
| V7 | Нет невидимых символов | `[\u200B-\u200D\u2060\uFEFF\u00AD\u00A0\u202F\u2007\u180E]` | да | error |
| V8 | Нет латиницы внутри русских слов | слово с кириллицей и латиницей (кроме защищённых токенов) | да | error |
| V9 | Нет висячих предлогов | последнее слово строки — предлог из списка `d-hanging-prepositions`, следующая строка непустая | да | error |
| V10 | Пробелы вокруг пунктуации/слэша | `/[ \t]+[.,;:!?]/`; `/(?<=[\p{L}\p{N}])[ \t]+\/[ \t]*(?=[\p{L}\p{N}])/u` (кроме защищённых) | да | error |
| V11 | Нет паразитов ALWAYS | словарь ALWAYS с границами слова `(?<![\p{L}\p{N}_])…(?![\p{L}\p{N}_])` | да | error |
| V12 | Нет паразитов POSITIONAL/MULTIWORD в границах | шаблоны: начало предложения + запятая; между запятыми; между тире; в конце фразы | да | error |
| V13 | Нет повторов слов | `/([A-Za-zА-Яа-яЁё]+)-\1/` (кроме `очень-очень`, `чуть-чуть`, `еле-еле`); `\b(\w+)(?:\s+|\s*,\s*)\1\b` | да | error |
| V14 | Нет обрезков и заикания | `/\b([A-Za-zА-Яа-яЁё]{2,5})(?:-\1)+-/`; `/\b[A-Za-zА-Яа-яЁё]{1,3}-[ \t]*$/m` | да | error |
| V15 | Нет артефактов файлов | номер страницы отдельной строкой (как `f-page-numbers`); строка-разделитель `/^[ \t]*([-*•—_=])\1{2,}[ \t]*$/m` | да | error |
| V16 | Текст непустой | есть хотя бы одна буква `/\p{L}/u` | нет | error |
| V17 | Доля кириллицы ≥ 50% | кириллические буквы / все буквы | нет | warning |
| V18 | Удалено ≤ 40% символов | `sourceLength ? 1 - text.length / sourceLength : 0 ≤ MAX_REMOVED_RATIO` | нет | warning |
| V19 | Нет ложных стартов | три шаблона для dash / comma / fragment (как `d-false-start-*`) | да | error |
| V20 | Нет растягиваний | `/\b([A-Za-zА-Яа-яЁё]+)-([A-Za-z])\2+\b/`; повтор буквы 3+ раз внутри слова; аббревиатуры не трогать | да | error |
| V22 | Нет многоточий подвисаний | `...,`, `—,`, `…,`, несколько `...` подряд, многоточие внутри предложения вместо запятой | да | error |

### 3.4. Autofix — цикл починки

`runAutofix(text, sourceLength)`:

1. Проход (не больше `AUTOFIX_MAX_PASSES = 3`): `report = validate(current, { sourceLength })`; если `report.ok` — стоп.
2. Берём нарушения `severity: "error"` и `fixable: true`; по `CRITERION_RULES` собираем id правил cleaner.
3. Применяем **только эти** правила к текущему тексту (в порядке реестра `CLEANUP_RULES`).
4. Если проход не изменил текст — стоп (защита от холостого цикла). Иначе следующий проход.
5. Возврат: `{ text, passes, appliedRules, validation: report последнего прохода }`.

`CRITERION_RULES` (`autofix/criterion-rules.ts`):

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

V16, V17, V18 не чинятся. V16 отсекается в оркестраторе (`outcome: "empty_text"` → run `FAILED`, `error = "empty_text"`).

### 3.5. LLM-этап — как запускать модель

**Что возвращает модель.** Только список точечных правок:

```json
{"edits":[{"input":"точная подстрока из исходного текста","replace":"на что её заменить"}]}
```

`input` — дословная подстрока исходного текста; `replace` — новая формулировка, `""` означает удаление.

**Промпт.** Строка `prompts.name = "transcript_cleanup"`; её `file_version` сохраняется в `assistant_runs.prompt_version`. Текст сидируется (§5) и может правиться в БД без деплоя.

**Провайдеры и параметры модели** разделены по назначению:

- Groq обслуживает только STT: `GROQ_API_KEY`, фиксированные endpoint `https://api.groq.com/openai/v1` и модель `whisper-large-v3`.
- LLM-этап `transcriptStep` обслуживает ClaudeHub: `CLAUDEHUB_API_KEY`, endpoint `https://api.claudehub.fun/v1`, фиксированная модель `deepseek-v4.1-flash` из общего реестра моделей.
- `LLM_TEMPERATURE = 0`, `LLM_MAX_TOKENS = 4096`, TTFT = 120 000 мс, idle timeout = 60 000 мс, `LLM_REASONING_EFFORT = medium`, `LLM_MAX_REPAIR_ATTEMPTS = 3`, `LLM_MAX_EDITS = 200`, `LLM_MAX_EDIT_LENGTH = 2000`.

**Вызов ClaudeHub** (`integrations/llm/openai-compatible-llm.ts`):

```text
POST https://api.claudehub.fun/v1/chat/completions
Authorization: Bearer {CLAUDEHUB_API_KEY}
{
  "model": "deepseek-v4.1-flash",
  "temperature": 0,
  "max_tokens": 4096,
  "stream": true,
  "reasoning_effort": "medium",
  "response_format": { "type": "json_object" },
  "messages": [ { "role": "system", "content": promptText }, { "role": "user", "content": text }, ... ]
}
→ SSE delta.content + delta.reasoning/reasoning_content + usage
```

Единый LLM-транспорт обёрнут в `withRetry`: повторяются сетевые сбои, timeout, 429 и 5xx до 3 раз. TTFT и idle timeout независимы; usage/cost суммируется по всем ответам repair-цикла. Если API не вернул `usage.cost`, оценка — `(promptTokens + completionTokens) / 1_000_000 * 0.40` USD.

**Схема ответа** (`llm/schema.ts`, Zod):

```ts
const LlmEditSchema = z.object({
  input: z.string().min(1).max(LLM_MAX_EDIT_LENGTH),
  replace: z.string().max(LLM_MAX_EDIT_LENGTH),
});
const LlmEditsResponseSchema = z.object({
  edits: z.array(LlmEditSchema).max(LLM_MAX_EDITS),
});
```

**Self-repair: ошибка возвращается модели.** Ответ модели проверяется до принятия. Если проверка не прошла, ошибка формулируется текстом и отправляется модели вместе с её предыдущим ответом, чтобы она исправила именно эти ошибки и не повторяла их. Это известный паттерн (validation-feedback retry / self-repair): детерминированный валидатор отдаёт ошибку с путём и причиной, цикл ограничен 2–3 попытками.

Что проверяет `check-response.ts`:

1. **JSON**: ответ парсится как объект; иначе ошибка `ответ не является валидным JSON: <причина>`.
2. **Схема (Zod)**: каждая ошибка превращается в строку с путём, например `edits[0].replace: ожидается строка, получено null`.
3. **Применимость правок к `autofix.text`** (dry-run, без изменения текста):
   - `input` не найден → `edits[i].input: фрагмент не найден в тексте дословно`;
   - `input` встречается больше одного раза → `edits[i].input: фрагмент встречается несколько раз, уточни его`;
   - `input === replace` → `edits[i]: правка ничего не меняет, убери её`.
   Проверка идёт по исходному `autofix.text`, чтобы ошибки были однозначными.

Цикл `runLlmCleanup`:

```ts
const messages = [
  { role: "system", content: promptText },
  { role: "user", content: text },
];

for (let attempt = 1; attempt <= LLM_MAX_REPAIR_ATTEMPTS; attempt++) {
  const { rawContent } = await callModel({ messages });        // withRetry внутри
  const checked = checkResponse(rawContent, text);              // JSON + Zod + применимость

  if (checked.ok) {
    return { status: "ok", edits: checked.edits, attempts: attempt, repairUsed: attempt > 1, errorCode: null, errors: [] };
  }

  if (attempt === LLM_MAX_REPAIR_ATTEMPTS) break;

  messages.push({ role: "assistant", content: rawContent });
  messages.push({ role: "user", content: buildRepairMessage(checked.errors) });
}

return { status: "reverted", edits: null, attempts: LLM_MAX_REPAIR_ATTEMPTS, repairUsed: true, errorCode: "llm_invalid_response", errors: lastErrors };
```

`buildRepairMessage(errors)` (шаблон):

```text
Твой предыдущий ответ не прошёл проверку. Ошибки:
- <ошибка 1>
- <ошибка 2>

Исправь только перечисленные ошибки и верни ответ целиком заново: строго JSON
{"edits":[{"input":"...","replace":"..."}]} без пояснений и без markdown.
```

**Фолбэки** (сбой LLM не переводит run в `FAILED`):

- после всех попыток ответа нет/невалиден → `status: "reverted"`, `errorCode`: `llm_unavailable` (сеть/таймаут/HTTP после `withRetry`) или `llm_invalid_response` (не прошёл проверку), `llm_diff = null`, `textAfter = autofix.text`;
- применили валидные правки, но текст стал пустым/без букв → `status: "reverted"`, `errorCode: "llm_emptied_text"`, `textAfter = autofix.text`, `llm_diff` сохраняется (видно, что предлагала модель);
- `{"edits":[]}` → `status: "ok"`, `textAfter = autofix.text`.

### 3.6. Diff — применение правок

`applyReplaceEdits(text, edits)` — чистая функция. Правки применяются последовательно к текущему тексту; для каждой ищем точное вхождение `input` (case-sensitive, без нормализации):

- ровно одно вхождение → заменяем на `replace`;
- ноль вхождений → пропускаем, причина `not_found`;
- больше одного → пропускаем, причина `ambiguous` (не угадываем);
- пустой `input` → пропуск, причина `invalid`.

Результат: `{ text, applied, skipped: [{ index, inputPreview (≤ 80 символов), reason }] }`.

`llm_diff` = валидный массив `edits` в том виде, как его вернула модель (включая пропущенные правки). Нет валидного списка — `llm_diff = null`.

### 3.7. Finalize — итог, статистика, хэш

`finalize-transcript.ts` собирает итоговый объект (его возвращает оркестратор). `stats.ts` формирует `pipeline_stats` (jsonb), `hash.ts` — `sha256(text_after)` в hex.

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
    "violations": [{ "criterion": "V17", "count": 1, "samples": ["example"], "fixable": false, "severity": "warning" }]
  },
  "llm": {
    "status": "ok",
    "errorCode": null,
    "model": "deepseek-v4.1-flash",
    "attempts": 2,
    "repairUsed": true,
    "errors": [],
    "promptName": "transcript_cleanup",
    "promptVersion": "1",
    "editsReturned": 3,
    "applied": 2,
    "skipped": [{ "inputPreview": "ну вот мы с тобой...", "reason": "not_found" }]
  }
}
```

`removedRatio = inputChars ? 1 - outputChars / inputChars : 0`. В `skipped` не хранить длинные фрагменты. `llm` отсутствует, если до LLM не дошли. `errors` в stats — последние строки ошибок проверки (короткие).

## 4. Общий `withRetry` — `server/src/shared/lib/retry.ts`

Единый хелпер ретраев всего бэкенда. Используется для **всех** запросов к моделям (Whisper и LLM) и любых других повторяемых операций (внешние HTTP, будущие адаптеры).

```ts
export type RetryOptions = {
  attempts?: number;                       // всего попыток, по умолчанию 3
  delayMs?: number;                        // пауза между попытками, по умолчанию 1000
  shouldRetry?: (error: unknown) => boolean; // по умолчанию retryable-ошибки
  onRetry?: (error: unknown, nextAttempt: number) => void;
};

export async function withRetry<T>(operation: () => Promise<T>, options?: RetryOptions): Promise<T>;
```

Поведение:

- вызывает `operation()`; при ошибке проверяет `shouldRetry(error)`; если попытка не последняя — ждёт `delayMs` (1 секунда) и повторяет;
- после последней попытки пробрасывает последнюю ошибку;
- по умолчанию повторяются: сетевые ошибки (`fetch failed`, `ECONNRESET`, `ETIMEDOUT`, DNS), таймаут (`AbortError`/собственный timeout), HTTP `408`, `429`, `500–599`, пустое тело ответа модели;
- не повторяются: `400`, `401`, `403`, `404`, `422` и ошибки валидации/конфигурации;
- логирует номер попытки и класс ошибки; никогда не пишет ключи и текст транскрипта.

Обязательные места применения: `integrations/stt/whisper-stt.ts` (сетевой вызов STT) и `integrations/llm/openai-compatible-llm.ts` (каждый HTTP-вызов LLM). Важно не путать уровни: `withRetry` — транспортные повторы; возврат ошибок валидации модели (self-repair, §3.5) — отдельный цикл уровня LLM.

## 5. Supabase: данные, миграции, сид

Подключение — через `DATABASE_URL`, которая уже задана в окружении проекта (локально лежит в корневом `.env.development.local`); код берёт её как `process.env.DATABASE_URL`. Драйвер `pg` + Drizzle (`drizzle-orm/node-postgres`, единый `Pool`). `sslmode=require` уже в строке подключения. Ключи `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` в срезе не нужны: в коде используется только `DATABASE_URL`, остальные остаются заделом на Storage/Auth и в клиент не попадают. RLS в срезе не настраивается: доступ к БД идёт только с сервера, пользователь один.

Миграции: `pnpm --dir server db:generate` (drizzle-kit генерирует SQL в `server/drizzle/`, коммитится) и `pnpm --dir server db:migrate` (применяет SQL через `DATABASE_URL`) либо тот же SQL выполняется в Supabase SQL Editor. `pnpm --dir server db:seed` — идемпотентно.

### Таблицы (4 шт.)

Все PK — `uuid` (`default gen_random_uuid()`), времена — `timestamptz` UTC, поля Drizzle — camelCase, колонки — snake_case. Enum'ы: `assistant_run_status` (`PROCESSING | DONE | FAILED`), `assistant_context_status` (`IN_CONTEXT | ARCHIVED`).

**`assistants`** — владелец прогонов и контекста (в срезе одна строка).

| Поле | Тип / ограничения | Комментарий |
|---|---|---|
| `id` | uuid PK | |
| `key` | text NOT NULL UNIQUE | машинный ключ, сидируется `main` |
| `name` | text NOT NULL | «AI-ассистент» |
| `prompt_version` | text NOT NULL default `'1'` | версия основного промпта; в срезе не используется |
| `tools` | jsonb NOT NULL default `'[]'` | 19 намерений `{ name, description }` из MainPlan §5.3; задел |
| `created_at`, `updated_at` | timestamptz NOT NULL default now() | |

**`prompts`** — тексты промптов, одна строка на имя.

| Поле | Тип / ограничения | Комментарий |
|---|---|---|
| `id` | uuid PK | |
| `name` | text NOT NULL UNIQUE | `transcript_cleanup`, `assistant_main` |
| `text` | text NOT NULL | текст промпта |
| `file_version` | text NOT NULL default `'1'` | поднимается вручную при изменении текста |
| `created_at`, `updated_at` | timestamptz NOT NULL default now() | |

**`assistant_runs`** — история «вход → финальный транскрипт».

| Поле | Тип / ограничения | Комментарий |
|---|---|---|
| `id` | uuid PK | |
| `assistant_id` | uuid NOT NULL FK → `assistants.id` (RESTRICT) | |
| `prompt_version` | text NULL | `file_version` промпта `transcript_cleanup`; NULL, если LLM не вызывался |
| `status` | enum NOT NULL default `'PROCESSING'` | `PROCESSING → DONE \| FAILED`, обратных переходов нет |
| `text_before` | text NULL | сырой вход: текст Whisper или отправленный текст |
| `text_after` | text NULL | итог; только у `DONE` |
| `llm_diff` | jsonb NULL | массив `{ input, replace }` как вернула модель; NULL, если не было валидного списка |
| `content_hash` | text NULL | `sha256(text_after)` hex; только у `DONE` |
| `error` | text NULL | короткий код причины у `FAILED` |
| `pipeline_stats` | jsonb NULL | сводка этапов (§3.7), может быть и у `FAILED` |
| `created_at`, `updated_at` | timestamptz NOT NULL default now() | |

Индексы: `(assistant_id, created_at DESC)`, `(content_hash)`. `source`, `channel`, `duration_ms`, `stt_model` не храним.

**`assistant_context`** — окно контекста для будущего агента.

| Поле | Тип / ограничения | Комментарий |
|---|---|---|
| `id` | uuid PK | |
| `assistant_id` | uuid NOT NULL FK → `assistants.id` (CASCADE) | |
| `run_id` | uuid NULL FK → `assistant_runs.id` (SET NULL) | откуда текст; partial unique `WHERE run_id IS NOT NULL` |
| `text` | text NOT NULL | итоговый текст на момент сохранения |
| `status` | enum NOT NULL default `'IN_CONTEXT'` | `IN_CONTEXT` — в окне, `ARCHIVED` — хранится, но вне окна |
| `created_at` | timestamptz NOT NULL default now() | по нему сортировка окна |

Индексы: `(assistant_id, status, created_at DESC)`.

### Инварианты

- `DONE`-run всегда имеет непустые `text_before`, `text_after`, `content_hash`; `FAILED` — `error` и пустые `text_after`/`content_hash`.
- Завершение run (`DONE`) и вставка строки контекста — в одной транзакции.
- В `IN_CONTEXT` у ассистента всегда ≤ 20 записей; лишние переводятся в `ARCHIVED`, не удаляются. Выборка окна: `WHERE assistant_id = ? AND status = 'IN_CONTEXT' ORDER BY created_at DESC, id DESC LIMIT 20` (для агента отдавать oldest → newest).
- В контекст попадают только `DONE`-прогоны. Одна строка контекста на run.

### Сид (`shared/db/seed.ts`, `pnpm --dir server db:seed`)

Идемпотентно: `ON CONFLICT (key) DO NOTHING` для ассистента, `ON CONFLICT (name) DO NOTHING` для промптов (не затирает правки).

1. Ассистент `key = 'main'`, `name = 'AI-ассистент'`, `prompt_version = '1'`, `tools` = 19 намерений из MainPlan §5.3.
2. Промпт `assistant_main`, `file_version = '1'`: заготовка основного промпта (в срезе не вызывается).
3. Промпт `transcript_cleanup`, `file_version = '1'`:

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

## 6. HTTP API, use cases, ошибки

### 6.1. Эндпоинты (`app/routes/`)

| Метод и путь | Запрос | Ответ 200 | Назначение |
|---|---|---|---|
| `POST /api/voice/transcriptions` | `multipart/form-data`: `audio` (файл), `durationMs` (опционально) | `{ id, text, createdAt }` | голос → Whisper → пайплайн → БД |
| `POST /api/assistant/text-inputs` | JSON `{ "text": "..." }` | `{ id, text, createdAt }` | текст → пайплайн → БД |
| `GET /api/assistant/runs?limit=50` | — | `{ runs: [{ id, text, createdAt }] }` | история `DONE` для `/voice/review` |
| `GET /api/assistant/runs/:id` | — | `{ run: { id, text, createdAt } }` | выбранный транскрипт |
| `GET /health` | — | `{ ok: true }` | проверка живости |

CORS: разрешённые origin из `APP_ORIGINS` (по умолчанию `http://localhost:3000`), методы `GET`, `POST`. Ошибки отдаются в формате `{ "error": { "code": "...", "message": "..." } }`.

### 6.2. Валидация входа (до создания run)

- Аудио: MIME из allowlist (сравнивать базовый MIME до `;`): `audio/webm`, `audio/ogg`, `audio/mp4`, `audio/mpeg`, `audio/wav`; размер ≤ `MAX_AUDIO_BYTES = 20 * 1024 * 1024` (лимит `@fastify/multipart`); `durationMs`, если передан, — число `0 < durationMs ≤ 5 мин`.
- Текст: строка, после `trim()` непустая, содержит буквы, длина ≤ `MAX_TEXT_LENGTH = 10 000`.
- Нарушение → `400`, run не создаётся.

### 6.3. Голос — `acceptVoiceInput`

1. `assistant = assistants.getByKey("main")`; нет — ошибка конфигурации, run не создаётся, ответ 503.
2. `run = assistantRuns.createProcessing(assistant.id)` — `status = PROCESSING`.
3. `rawText = stt.transcribeAudio({ audio, mimeType })` (внутри `withRetry`). Ошибка → `failRun(run.id, { error: "stt_failed" })`, ответ 502, `text_before` NULL.
4. Нет букв в `rawText` → `failRun(run.id, { textBefore: rawText, error: "empty_transcript" })`, ответ 422.
5. `result = await runFinalization(rawText, deps)`:
   - `outcome: "ok"` → идём к сохранению;
   - `outcome: "empty_text"` → `failRun(run.id, { textBefore: rawText, error: "empty_text", pipelineStats: result.stats })`, ответ 422;
   - `prompt_not_configured` → `failRun(..., error: "prompt_not_configured")`, ответ 500;
   - прочая ошибка → `failRun(..., error: "pipeline_failed")`, ответ 500.
6. `persist-run.ts` — одна транзакция: `UPDATE assistant_runs SET status='DONE', text_before, text_after, llm_diff, prompt_version, content_hash, pipeline_stats, error=NULL, updated_at=now() WHERE id = $id AND status='PROCESSING' RETURNING created_at`; `INSERT assistant_context (assistant_id, run_id, text, status) VALUES (..., 'IN_CONTEXT')`; `UPDATE assistant_context SET status='ARCHIVED' WHERE assistant_id = $assistantId AND status='IN_CONTEXT' AND id NOT IN (последние 20 по created_at DESC, id DESC)`.
7. Ответ: `{ id: run.id, text: textAfter, createdAt }`.

Ошибка транзакции → best-effort `failRun(run.id, { error: "save_failed" })`, ответ 500.

### 6.4. Текст — `acceptTextInput`

Ассистент `main` → `createProcessingRun` → `rawText = text` (как отправлен) → `runFinalization` → `persist-run.ts`. Whisper не вызывается; пайплайн тот же. Общая часть (финализация + сохранение) не дублируется между use case.

### 6.5. Статусы и ошибки

| Ситуация | Статус run | HTTP | Что видит пользователь |
|---|---|---|---|
| Успех | `DONE` | 200 | Финальный текст на `/voice/review` и в истории |
| LLM упал / ответ невалиден / правки опустошили текст | `DONE`, текст после autofix, `llm.status = "reverted"` | 200 | Текст без акцента на сбое |
| STT упал | `FAILED`, `stt_failed` | 502 | «Не удалось распознать, попробуйте ещё раз» |
| STT вернул текст без букв | `FAILED`, `empty_transcript` | 422 | «Не удалось распознать речь» |
| Нет промпта `transcript_cleanup` | `FAILED`, `prompt_not_configured` | 500 | «Сервис временно недоступен» |
| Внутренняя ошибка/сохранение | `FAILED`, `pipeline_failed` / `save_failed` | 500 | «Сервис временно недоступен» |
| Невалидный запрос/лимиты | запись не создаётся | 400 | «Слишком длинная запись» / «Неподдерживаемый формат» / «Введите текст» |
| Нет БД / ассистента `main` | записи нет или `FAILED` | 503 | «Сервис временно недоступен» |

`FAILED`-записи в историю не выводятся. В логах нет текста транскрипта, аудио и ключей.

## 7. Фронтенд (`src/`) — что меняется

- **API-клиент**: `NEXT_PUBLIC_API_URL` (например `http://localhost:4000`); новый `src/features/voice-recording/lib/api.ts` с `submitVoiceRecording(blob, durationMs)`, `submitTextInput(text)`, `fetchRuns(limit)`, `fetchRun(id)`; разбор `{ id, text, createdAt }` и `{ error: { code, message } }`, типизированные ошибки.
- **Реальная запись** в `src/features/voice-recording/model/use-voice-recorder.ts`: статусы `idle | requesting | recording | paused | stopping` (+ `uploading`/`processing`/`error` на странице); `getUserMedia({ audio: true })`, `MediaRecorder` с MIME по приоритету `audio/webm;codecs=opus` → `audio/ogg;codecs=opus` → `audio/mp4` → первый поддерживаемый; пауза/возобновление; авто-стоп на 5 минутах; отключение дорожек на стоп/отмену/unmount; отказ в микрофоне → понятная ошибка.
- **UI рекордера**: `voice-recorder.tsx` становится презентационным (состояние + колбэки), в `idle` — кнопка «Начать запись» (сейчас запись стартует сразу); `RecorderStatusBadge`, `RecorderTimer` под новый статус; `Waveform` не менять.
- **`/voice`**: переключатель «Голос / Текст» на существующем `SegmentedTabs`; после «Стоп» — загрузка, статус «Распознаём…» → «Обрабатываем…»; успех → `router.push("/voice/review?runId=<id>")`; ошибка — сообщение и возможность повторить; текстовая вкладка — `textarea` + лимит 10 000 + отправка по тому же пути.
- **`/voice/review`**: `app/voice/review/page.tsx` (Next 16: `await searchParams`) передаёт `runId`; view запрашивает у бэкенда выбранный run (или последний) и историю `DONE`; верхний блок — карточка с полным финальным текстом и датой (`formatDateTime`), ниже — список истории со ссылками `?runId=`. Если бэкенд недоступен — пустое состояние «История пока недоступна», без падения. Показывается именно финальный транскрипт (после cleaner, autofix и LLM), а не задача.
- **Удаление моков полностью**: `src/mock/**`, `public/mock/**`, вызов `installMockData()` в `src/widgets/app-shell/ui/app-shell.tsx`; `voiceDraft`, `voiceRecordingSeconds`, `resetVoiceDraft`, `updateVoiceDraft`, `confirmVoiceDraft`, тип `VoiceDraftTask` из `src/entities/task/**`; папка `src/features/voice-draft-review/**`. Остальные экраны остаются без данных (пустые состояния) — это ожидаемо до подключения следующих модулей.

## 8. Зависимости

- `server/`: runtime — `fastify`, `@fastify/cors`, `@fastify/multipart`, `drizzle-orm`, `pg`, `zod`, `dotenv`; dev — `typescript`, `tsx`, `drizzle-kit`, `@types/pg`, `@types/node`, `vitest`. Пакетный менеджер — pnpm, свой `server/pnpm-lock.yaml`.
- Корень (фронтенд): новых зависимостей не требуется.

## 9. `.env.example` — все нужные API и ключи

`server/.env.example` (в этом проекте `DATABASE_URL` уже задана в окружении — дублировать её не нужно; в примере она показана как формат для запуска `server/` вне v0):

```dotenv
PORT=4000
APP_ORIGINS=http://localhost:3000

# Supabase. В v0 и на Vercel DATABASE_URL приходит из окружения проекта (process.env.DATABASE_URL).
DATABASE_URL=postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require

# В срезе не используются; задел на Storage/Auth. Только сервер, никогда не в клиент.
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# Groq используется только для транскрибации.
GROQ_API_KEY=
STT_LANGUAGE=ru
STT_TIMEOUT_MS=60000

# ClaudeHub используется для LLM; transcriptStep закреплён за deepseek-v4.1-flash.
CLAUDEHUB_API_KEY=
LLM_TEMPERATURE=0
LLM_MAX_TOKENS=4096
LLM_TTFT_TIMEOUT_MS=120000
LLM_IDLE_TIMEOUT_MS=60000
LLM_REASONING_EFFORT=medium
LLM_JSON_MODE=json_object
LLM_COST_PER_MILLION_TOKENS_USD=0.40
```

`.env.example` в корне (фронтенд):

```dotenv
NEXT_PUBLIC_API_URL=http://localhost:4000
```

Секреты не попадают в клиент, blueprint и репозиторий (`.env*` уже в `.gitignore`). `DATABASE_URL` и `NEXT_PUBLIC_API_URL` уже доступны проекту через корневой `.env.development.local`, который dev-скрипт `server` подгружает сам. Остальные ключи (`STT_*`, `LLM_*`) добавляет пользователь позже; без них импорт модулей не падает — ошибка конфигурации возникает только при реальном обращении.

## 10. Тесты и проверка

- `pnpm --dir server typecheck` — без ошибок.
- `pnpm --dir server test` (vitest, без сети и БД):
  - cleaner: по представителю из каждой группы правил (HTML/невидимки, страницы/колонтитулы/переносы, гомоглифы/ложные старты/повторы/заикание, паразиты ALWAYS/POSITIONAL, «ну»-исключение, защита URL/e-mail);
  - validate: срабатывание V1–V20, V22; `ok` не зависит от warning; V18 считается от `sourceLength`;
  - autofix: чинит fixable-нарушения, `passes ≤ 3`, останавливается на `ok` и при отсутствии изменений;
  - `applyReplaceEdits`: единственное вхождение применяется; нет вхождения → `not_found`; несколько → `ambiguous`; последовательные правки видят изменения предыдущих; `replace: ""` удаляет; пустой `input` → `invalid`;
  - `checkResponse`: markdown-обёртка снимается; битый JSON → ошибка; неверные типы → ошибка с путём; `not_found`/`ambiguous` правки → ошибка применимости;
  - `runLlmCleanup` с подставным `callModel`: валидный ответ с первого раза; невалидный → модель получает сообщение с ошибкой и со второй попытки отвечает верно (`attempts = 2`, `repairUsed = true`); три невалидных ответа → `reverted`, `llm_invalid_response`;
  - `runFinalization`: валидные правки меняют текст; LLM упал/невалиден → откат к тексту после autofix; правки опустошают текст → `llm_emptied_text`; отсутствие промпта → `prompt_not_configured`; V16 → `empty_text`;
  - `withRetry`: успех со 2-й попытки; 3 неудачи → ошибка; неретраибельная ошибка (`400`) не повторяется; пауза `delayMs` (fake timers);
  - helper окна контекста: из 25 записей в окне остаются 20 последних, остальные — кандидаты на `ARCHIVED`.
- Проверка с Supabase (вручную, после подключения пользователем): миграция на чистую БД; повторный сид без дублей; успешный голосовой и текстовый вход → `DONE`, заполнены `text_before`, `text_after`, `llm_diff`, `prompt_version`, `content_hash`, `pipeline_stats`, в контексте `IN_CONTEXT`; 21+ прогонов → `IN_CONTEXT` ровно 20; сбой LLM → `DONE` с текстом после autofix и `llm.status = "reverted"`.
- Браузер (локально, с запущенным `server/`): запись → «Распознаём…» → `/voice/review?runId=…` с финальным текстом и историей; отказ в микрофоне — ошибка; вкладка «Текст» — тот же экран; обновление `/voice/review` без `runId` показывает последний транскрипт.

## 11. Порядок работ

1. `server/` с нуля: `package.json`, `tsconfig.json`, Fastify-приложение, CORS, `/health`, `shared/lib/env.ts`, `shared/lib/errors.ts`.
2. Схема Drizzle (4 таблицы + enum'ы), `drizzle.config.ts`, миграция, `seed.ts`. Подключение — по уже заданной `process.env.DATABASE_URL`.
3. Репозитории `assistants`, `prompts`, `assistant-runs`, `assistant-context` (+ helper окна 20, `persist-run.ts`).
4. Чистое ядро пайплайна с тестами: `cleaner` → `validate` → `autofix` → `diff` → `llm/check-response` + `finalize`.
5. `shared/lib/retry.ts`, адаптеры STT и LLM, `runLlmCleanup` с self-repair, `orchestrator.ts`, use cases, роуты.
6. Фронтенд: API-клиент, реальный рекордер, `/voice`, `/voice/review`.
7. Удаление моков, `voice-draft-review`, `voiceDraft`; чистка импортов.
8. Проверка по §10; коммит в рабочую ветку.

## 12. Решения по умолчанию

1. **Расположение**: бэкенд целиком в `server/`; `src/` — только фронтенд. Связь — HTTP по `NEXT_PUBLIC_API_URL`.
2. **Supabase**: строка подключения уже в окружении (`process.env.DATABASE_URL`); сервер читает её напрямую, ключи `SUPABASE_*` в срезе не используются. Схема и миграции — как в §5.
3. **Модели**: пользователь задаёт свои через env; адаптеры используют OpenAI-совместимые HTTP-контракты (`/audio/transcriptions` для STT и `/chat/completions` для LLM), так что подходит любой совместимый провайдер, включая локальный.
4. **Ретраи**: `withRetry` — 3 попытки, пауза 1 с; обязателен для всех запросов к моделям.
5. **Self-repair**: до 3 обращений к модели; в контекст возвращаются предыдущий ответ и список ошибок (JSON, схема, применимость правок). Транспортные ретраи и self-repair — разные уровни.
6. **Сбой LLM не роняет диктовку**: run `DONE` с текстом после autofix; отсутствие промпта — ошибка конфигурации (`FAILED`).
7. **Правки LLM**: применяются только при единственном точном вхождении `input`; остальные пропускаются и видны в `llm_diff` и `pipeline_stats.llm.skipped`.
8. **Текстовый ввод** проходит тот же пайплайн, что и голос, кроме STT.
9. **Файловые правила** `f-*` перенесены в cleaner; `f-hard-wraps` по умолчанию выключен; `f-page-numbers` и V15 срабатывают только на отдельную строку-номер.
10. **Чанкинг LLM не нужен**: 5 минут аудио и 10 000 символов текста помещаются в один запрос.
11. **Версии промптов**: одна строка на имя, `file_version` поднимается вручную; сид не перезаписывает существующие строки.
12. **Авторизация** — следующий этап (Telegram `initData` + allowlist); до этого сервер не публикуется в открытый доступ.
