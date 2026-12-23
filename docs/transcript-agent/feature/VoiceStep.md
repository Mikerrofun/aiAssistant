# VoiceStep: роли, контракты и текущая логика

Этот документ описывает текущий путь голосового и текстового ввода в API. Общая схема: **AssistantRun → VoiceRun → ValidationRun**. Подэтапы возвращают типизированные результаты родителю; отдельные `assistant_runs` для VoiceRun, ValidationRun, Cleaner, Autofix, LLM или DiffApply не создаются.

## 1. Роли модулей

| Модуль | Ответственность | Запись в БД |
|---|---|---|
| `features/assistant/assistant-run` | Внешний оркестратор. Загружает основного ассистента, создаёт один `assistant_runs(PROCESSING)`, вызывает VoiceRun, обрабатывает итог/ошибку и владеет persistence | Единственное место, где этот входной сценарий создаёт/обновляет run и сохраняет costs/context |
| `features/assistant/voice-input/voice-run` | Принимает audio или уже готовый text. Для audio запускает STT, затем вызывает ValidationRun; возвращает source, исходный текст, результат и результаты шагов | Нет |
| `features/assistant/voice-input/validation-run` | Последовательно запускает Cleaner → Autofix → LLM Run → DiffApply и возвращает подробный typed result | Нет |
| `features/assistant/voice-input/validation-run/llm-run` | Вызывает LLM с prompt и текстом, проверяет JSON/diff и при необходимости делает ограниченный self-repair | Нет |
| `entities/*/api/*repository.ts` | DB-операции, используемые оркестратором; `persistAssistantRun` выполняет одну транзакцию | Репозитории не создают дочерние run-ы |

Позже в AssistantRun можно добавить другие шаги рядом с VoiceRun. Сейчас входной HTTP-сценарий использует VoiceRun; текстовый запрос передаёт готовый text и пропускает STT.

## 2. Публичные endpoints

### Голос

`POST /api/voice/transcriptions` — `multipart/form-data`: `audio` (файл) и необязательный `durationMs`.

До создания run проверяется файл: разрешены `audio/webm`, `audio/ogg`, `audio/mp4`, `audio/mpeg`, `audio/wav`; максимум 20 MiB и 5 минут. Невалидная метаинформация возвращает `400 invalid_audio`, запись в БД не создаётся.

Успешный HTTP-ответ оставлен совместимым: `{ "id": "…", "text": "…", "createdAt": "…" }`.

### Готовый текст

`POST /api/assistant/text-inputs` — JSON `{ "text": "…" }`. Текст проверяется до создания run: он должен быть строкой с буквами, не пустой и не длиннее 10 000 символов. Ответ имеет ту же форму `{ id, text, createdAt }`. STT пропускается.

Подробности VoiceRun/ValidationRun доступны внутреннему вызывающему коду через типизированный результат `runAssistantRun`; HTTP-контракт не раскрывает внутренние этапы.

## 3. Внешний AssistantRun

Точка входа: `features/assistant/assistant-run/index.ts`, `runAssistantRun()`.

Порядок:

1. `getMainAssistantOrThrow()` находит `assistants.key = "main"`.
2. Создаёт ровно одну запись `assistant_runs` со статусом `PROCESSING`.
3. Вызывает `runVoiceRun()` с аудио или готовым текстом.
4. Если ValidationRun завершился с `empty_text`, переводит эту же запись в `FAILED`.
5. При успехе вызывает `persistAssistantRun()`. Одна DB-транзакция обновляет run в `DONE`, записывает финальный текст/diff/prompt version/pipeline stats, `costs`, добавляет один `assistant_context(IN_CONTEXT)` и архивирует старый контекст за окном последних 20 записей.
6. Возвращает `AssistantRunResult` со статусом, id, датой, source, textBefore/text, полным `voiceRun` и pipeline stats. HTTP-обёртки сохраняют прежний компактный ответ.

При ошибке до финальной транзакции AssistantRun best-effort переводит ту же запись `PROCESSING` в `FAILED`. Для неуспешных прогонов строки costs и context не остаются. Подэтапы не обращаются к DB.

### `AssistantRunResult` (схематично)

```ts
{
  id: string;
  status: "DONE";
  createdAt: Date;
  source: "voice" | "text";
  textBefore: string;
  text: string;
  voiceRun: VoiceRunResult;
  pipelineStats: PipelineStats | null; // { speechToText?: string[]; validationRun?: string[] }
}
```

## 4. VoiceRun: аудио → текст → ValidationRun

Точка входа: `features/assistant/voice-input/voice-run/index.ts`, `runVoiceRun()`.

Контракт принимает один из двух вариантов:

- `source: "voice"`, audio buffer, MIME type, optional STT adapter;
- `source: "text"`, готовый text.

Для audio вызывается `transcribeVoiceInput()` → `whisperStt` (OpenRouter, модель `openai/whisper-large-v3`). Аудио не сохраняется. Ошибка STT превращается в `VoiceRunError("stt_failed")`; транскрипт без букв — `VoiceRunError("empty_transcript", rawText)`. Для text этап STT возвращается как `skipped`.

Далее VoiceRun вызывает `runValidationRun(rawText, deps)` и возвращает:

- `outcome`, `source`, `rawText`, `textAfter`;
- `steps.speechToText` со статусом `completed | skipped` и транскриптом (null для text input);
- `steps.validationRun` с результатом каждого внутреннего шага, метриками, diff, prompt version и costs.

VoiceRun не создаёт записей, не выбирает ассистента и не принимает решений о сохранении.

## 5. ValidationRun: строгий порядок

Точка входа: `features/assistant/voice-input/validation-run/index.ts`, `runValidationRun()`.

### 5.1 Cleaner

`runCleanup(rawText)` применяет детерминированные правила из `lib/cleaner`. Возвращает `CleanupResult`: очищенный `text` и `changedRules` с дельтой символов. LLM на этом этапе не вызывается.

### 5.2 Autofix

`runAutofix(cleaner.text, rawText.length)` повторяет цикл Validate → применение только разрешённых исправлений до лимита проходов. Возвращает `AutofixResult`: текст, число проходов, применённые правила и финальный validation report.

Validate и apply не дублируют regex-прохождение по одному и тому же тексту:

- `scan()` в `lib/autofix/validate.ts` вместе с `count` и `samples` сохраняет снимки всех совпадений — `matches` (и `matchesByRule` для критериев, которые соответствуют конкретным правилам cleaner: V11 → `s-fillers-always`, V13 → `d-repeated-words`, V15 → `d-empty-markers`, V19 → `d-false-start-*`). Эти снимки кладутся в `ValidationViolation`.
- `runAutofix` собирает `Map<ruleId, cachedMatches | undefined>` из фиксируемых error-нарушений и передаёт его в `applyRulesById`.
- Правила с cached-путём (`s-fillers-always`, `d-repeated-words`, `d-false-start-dash/comma/fragment`, `d-empty-markers`, `m-invisible`, `m-replacement-char`) применяют снимки матчей через `collectMatchEdits` → `applyTextEdits` / `applyMatchesReverse` без повторного regex-exec. Для правил, которые работают вне защищённых токенов, снимки дополнительно фильтруются `filterProtectedMatches` (URL, e-mail, домены, пути не изменяются).
- Если правило изменило текст, `applyRulesById` пересчитывает индексы кеша оставшихся правил по смещениям правок (`rebaseMatches`). При пересечении матча с правкой или после изменения текста некешируемым правилом кеш этого правила сбрасывается, и оно выполняется обычным regex-путём. Дубликаты правил в `CLEANUP_RULES` (`m-whitespace`, `m-blank-lines`) за один вызов применяются один раз.
- `matches`/`matchesByRule` живут только внутри вызова пайплайна и в БД не сохраняются: `pipeline_stats` хранит только коды ошибок каждого этапа.

Снимки не заменяют проверку: если cached-путь не дал правок, правило откатывается к обычному применению, а следующий проход Validate всё равно проверяет итоговый текст.

Если остаётся нарушение `V16` (нет букв), ValidationRun сразу возвращает `outcome: "empty_text"`. LLM и DiffApply пропускаются; costs пустые.

### 5.3 LLM Run

Если текст прошёл Autofix, ValidationRun загружает из таблицы `prompts` запись с именем **`voice_validation`**. Её `text` передаётся как system message, а текст после Autofix — как user message. Prompt нужен именно для запроса LLM о JSON diff; он не выполняет финальное применение.

LLM должен вернуть только объект:

```json
{"edits":[{"input":"точная подстрока исходного текста","replace":"новый фрагмент"}]}
```

`input` должен дословно встречаться ровно один раз; правки применяются по порядку, `replace: ""` удаляет фрагмент, отсутствие правок — `{"edits":[]}`. `llm-run` проверяет JSON/schema, ограничивает количество/размер edits, проверяет guard (потеря длины текста не больше 30%, потеря уникальных чисел не больше 12%) и при неудачном/частичном diff запрашивает repair до `LLM_MAX_REPAIR_ATTEMPTS`.

Этот модуль возвращает `LlmRunResult`: edits или `null`, статус `ok | partial | reverted`, число попыток, ошибки, модель, token/cost usage и reasoning length. Здесь нет DB-вызова.

### 5.4 DiffApply

`runDiffApply(autofix.text, llmRun)` — отдельный детерминированный шаг. `applyReplaceEdits()` принимает только непустой уникальный `input`, применяет последовательные замены и возвращает applied/skipped edits. Если получившийся текст пуст, этап откатывается к тексту после Autofix.

Результат `DiffApplyResult` содержит `outcome: applied | unchanged | reverted`, `textBefore`, `candidateText`, безопасный `textAfter`, diff, applied и skipped. В `assistant_runs.llm_diff` сохраняется итоговый diff; в `pipeline_stats` сохраняются только коды ошибок этапа.

### 5.5 Итог ValidationRun

`ValidationRunResult` включает итоговые `textBefore/textAfter`, `llmDiff`, `promptVersion`, `costs`, `pipelineStats` и `steps.cleaner/autofix/llmRun/diffApply`. LLM-ошибки и отклонённые edits сами по себе не валят прогон: применяется безопасный результат Autofix, а коды ошибок остаются в `pipelineStats`. Исключение конфигурации prompt — отдельный сбой `prompt_not_configured`.

`costs` — это `Partial<Record<"speechToText" | "validationRun", number | null>>`: по каждому этапу хранится только `costUsd`. Провайдеры, модели и токены не дублируются в run — они заданы в конфигах. STT пишет свою стоимость под ключом `speechToText`. В model registry профиль LLM пока называется `transcriptStep` для совместимости с текущими настройками; это имя профиля выбора модели, не отдельная запись run.

## 6. Prompt для ручного seed

Короткий prompt находится в [`docs/Prompt/VoiceValidation.md`](../../Prompt/VoiceValidation.md). Приложение ищет строку таблицы `prompts` со значениями:

| Поле | Значение |
|---|---|
| `name` | `voice_validation` |
| `text` | текст из markdown code block в prompt-файле |
| `file_version` | например, `1` |

Код специально не добавляет эту запись в `seed.ts`: владелец окружения сможет самостоятельно проверить/изменить prompt и добавить его в БД. Пока запись `voice_validation` отсутствует, ValidationRun выдаёт `prompt_not_configured`, а AssistantRun помечает единственный run как `FAILED`. Старый prompt `transcript_cleanup` больше не читается.

## 7. Сбои и HTTP-результаты

| Условие | HTTP / code | Run |
|---|---|---|
| Нет файла или audio метаданные невалидны | `400 invalid_audio` | не создаётся |
| Текст невалиден или слишком длинный | `400 invalid_text` | не создаётся |
| БД недоступна или не настроен `main` assistant | `503 service_unavailable` / `assistant_not_configured` | не создаётся |
| STT завершился ошибкой | `502 stt_failed` | `FAILED` |
| STT вернул пустой текст/без букв | `422 empty_transcript` | `FAILED` |
| Cleaner/Autofix оставили текст без букв (`V16`) | `422 empty_text` | `FAILED`, pipeline stats записываются |
| В `prompts` нет `voice_validation` | `500 prompt_not_configured` | `FAILED` |
| Неожиданное исключение в pipeline | `500 pipeline_failed` | `FAILED` |
| Ошибка итоговой транзакции | `500 save_failed` | `FAILED`; транзакция `DONE + costs + context` откатывается |
| LLM недоступен, вернул неверный JSON или guard отклонил правки | обычно `200` с безопасным текстом | `DONE`, ошибка/partial/reverted остаётся в stats |

`assistant_runs` создаётся только после входной валидации. При ошибке STT/ValidationRun дочернего run id нет: ошибка относится к единственному AssistantRun.

## 8. Основные файлы

```text
apps/api/src/features/assistant/
├── assistant-run/
│   ├── index.ts                         # внешний оркестратор и единый persistence boundary
│   └── model/{process-run,persist-run}.ts
└── voice-input/
    ├── index.ts                         # совместимые HTTP use cases
    ├── voice-run/                       # STT → ValidationRun, typed result
    ├── validation-run/                  # Cleaner → Autofix → LLM Run → DiffApply
    │   └── llm-run/                     # LLM diff generation/repair/guard
    ├── lib/{cleaner,autofix,finalize}/  # детерминированные шаги и stats
    └── model/                            # input validation и STT adapter wiring

Data/voice-step/
├── benchmark-run.json                   # 20 примеров (bad/borderline/good) для валидаторов
└── run-benchmark.ts                     # прогон Cleaner → Autofix → LLM Run → DiffApply без БД
```

## 9. Бенчмарк валидаторов без БД

`Data/voice-step/benchmark-run.json` содержит 20 небольших примеров (1–3 предложения): плохие тексты с нарушениями V1–V22 и хорошие/пограничные тексты без нарушений (включая защищённые URL/e-mail и исключения повторов). Для каждого кейса в `expect` указаны `validateOk`, ожидаемые `initialCriteria` и факт изменения текста Cleaner-ом.

Скрипт `Data/voice-step/run-benchmark.ts` (`pnpm benchmark:voice` из корня или `pnpm --filter @ai-assistant/api benchmark:voice`) прогоняет только валидаторы без записи в БД: `validate()` → `runCleanup()` → `runAutofix()` → `runLlmRun()` → `runDiffApply()`. Prompt `voice_validation` читается напрямую из markdown-файла `docs/Prompt/VoiceValidation.md`, а не из таблицы `prompts`. Для STT используется OpenRouter (`OPENROUTER_API_KEY`, модель `openai/whisper-large-v3`), базовый URL провайдеров берётся из env (`CLAUDEHUB_BASE_URL`, опционально `OPENROUTER_BASE_URL`). Для LLM используется `claudeHubLlm` (нужен `CLAUDEHUB_API_KEY`); флаги: `--no-llm` — пропустить LLM-этап, `--json` — вывести результаты в JSON, `--file <путь>` — указать другой набор кейсов, `--out <путь>` — сохранить сводку в указанный файл. После каждого прогона Markdown-сводка (итог, изменения по шагам и кейсам) сохраняется в `Data/voice-step/reports/voice-step-<дата-время>.md`.
