# AsistantRunConnect

Минимальная привязка существующей таблицы `assistant_runs` к странице **Настройки → Журнал действий** (`/settings/audit`) с кэшированием в `localStorage` и ленивой дозагрузкой.

## Цель и ограничения

- Не создавать новые колонки и миграции БД — переиспользовать `assistant_runs`.
- Не нагружать приложение фоновыми запросами: дозагрузка из БД запускается **только при входе на `/settings/audit`** (или по кнопке обновления).
- Мгновенно показывать уже сохранённые записи из `localStorage`, а поверх сразу выполнять запрос к БД для добора новых записей и обновлений статусов (`PROCESSING → DONE/FAILED`), затем сохранять результат обратно в `localStorage`.
- Не ломать существующий контракт `GET /api/assistant/runs` и `GET /api/assistant/runs/:id`, используемый в `/voice/review`.

## Реализация

### 1. Бэкенд (`apps/api`)

- Тип `AssistantRunHistoryItem` в `apps/api/src/entities/assistant-run/model/types.ts`:
  - `id`, `source` (`"voice" | "text" | null`), `stage` (`"stt" | "validation" | "saving" | "done" | null`), `status` (`"PROCESSING" | "DONE" | "FAILED"`), `text` (`textAfter`), `error`, `createdAt`.
- Метод `assistantRunsRepository.listHistory(assistantId, limit)` в `apps/api/src/entities/assistant-run/api/assistant-runs.repository.ts`:
  - читает последние записи по индексу `(assistant_id, created_at desc)` без фильтра по `DONE`.
- Функция `listRunHistory(limit)` в `apps/api/src/features/assistant/voice-input/model/transcript-history.ts`.
- Эндпоинт `GET /api/assistant/runs/history?limit=50` (макс. `200`) в `apps/api/src/app/routes/runs.routes.ts` возвращает `{ runs: AssistantRunHistoryItem[] }`.

### 2. Фронтенд (`apps/web`)

- **Типы** (`apps/web/src/entities/audit/model/types.ts`):
  - в `AuditOutcome` добавлен статус `"PROCESSING"`;
  - в `AuditEvent` добавлены необязательные поля `runId` и `run: { source, stage, status }` для привязки к `assistant_runs` и дальнейшего расширения без ломки существующих вызовов `log(...)`.
- **API-клиент и маппер** (`apps/web/src/entities/audit/lib/assistant-runs-api.ts`):
  - `fetchAssistantRunHistory(limit = 50)` запрашивает `${getApiBaseUrl()}/api/assistant/runs/history?limit=${limit}`.
  - `mapAssistantRunToAuditEvent(run)` формирует минимальную запись журнала со стабильным `id = "run:" + run.id` (для дедупликации при повторной синхронизации), категорией `"VOICE"`, заголовком по `source`/`status`, статусом (`DONE` / `ERROR` / `PROCESSING`) и укороченным превью `text` (до 240 символов) либо человекочитаемым текстом `error`.
- **Стор** (`apps/web/src/entities/audit/model/store.ts`):
  - расширен существующий `useAuditStore` через Zustand `persist` + `createJSONStorage(() => localStorage)`;
  - ключ хранения: `ai-assistant:audit-history:v1`, версия `1`;
  - персистятся только `events` и `lastSyncedAt` (без служебных `isSyncing`/`syncError`);
  - хранится до `200` последних событий, отсортированных по `createdAt` (desc);
  - `syncAssistantRuns(limit = 50)`:
    - защищён от параллельных вызовов через `isSyncing`;
    - мержит полученные записи по `id` и обновляет `events`, только если появились новые или изменились существующие;
    - при ошибке сети не затирает кэш `localStorage` и выставляет `syncError`.
- **Страница журнала** (`apps/web/src/views/audit/ui/audit-page.tsx`):
  - использует `useSyncExternalStore` для безопасного рендера на SSR/гидратации (без mismatch между пустым SSR и записями из `localStorage`);
  - в `useEffect` запускает `syncAssistantRuns()` — **единственное** место автоматической загрузки истории;
  - показывает кэш сразу, поверх — компактный индикатор проверки новых записей или время последнего обновления, а при ошибке сети — `InfoNote` с предупреждением поверх сохранённых записей;
  - добавлена кнопка ручного обновления в `PageHeading`.

## Точки расширения

- Добавить новые категории/подтипы событий (например, отдельные категории для других агентов или различение `text`/`voice`).
- По мере роста объёма перейти на инкрементальный запрос по `createdAt`/`id` вместо выборки последних `50` записей.
- При необходимости сразу писать созданный запуск в `useAuditStore` из `/voice`, не дожидаясь следующего открытия `/settings/audit`.
- Расширить `AuditEvent.run` (например, этапы/длительность/стоимость), когда появятся соответствующие требования в UI.

## Память диалога (context TTL)

Подключение настройки времени жизни контекста (`context_ttl_minutes`) к БД и экрану **Настройки → ИИ и память** (`/settings/ai`) как серверного состояния (Server State).

### Принятые решения

- Настройка хранится в существующей таблице **`assistants`** (колонка `context_ttl_minutes`, `integer NOT NULL DEFAULT 180`, `CHECK >= 0`), без создания новой таблицы `user_settings` и без добавления `ttl`/`expires_at` в каждую строку `assistant_context`.
- `0` означает **память выключена** (контекст не подмешивается в запросы к агенту). Отдельная boolean-колонка не создаётся.
- По умолчанию: **`180` минут (3 часа)**.
- Допустимые значения на уровне API/UI: `0` (выкл), `60` (1 час), `180` (3 часа), `300` (5 часов), `480` (8 часов).
- Без `cookies` и `localStorage` для хранения настройки: источник правды — Postgres, чтение и обновление на фронте идут через API + `SWR`.
- Физическая архивация в `assistant_context` остаётся по количеству (`CONTEXT_WINDOW_LIMIT = 20`); проверка TTL выполняется лениво при чтении контекста (следующий этап).

### Реализация

#### 1. Бэкенд (`apps/api`)

- **Схема БД** (`apps/api/src/shared/db/schema/assistant.ts` + Drizzle-миграция):
  - в таблицу `assistants` добавлено поле `contextTtlMinutes` (`context_ttl_minutes`, `integer NOT NULL DEFAULT 180`) и ограничение `assistants_context_ttl_minutes_check (context_ttl_minutes >= 0)`.
- **Константы и валидация** (`apps/api/src/entities/assistant/model/settings.ts`):
  - `CONTEXT_TTL_DISABLED = 0`, `DEFAULT_CONTEXT_TTL_MINUTES = 180`, `ALLOWED_CONTEXT_TTL_MINUTES = [0, 60, 180, 300, 480]`;
  - Zod-схема `updateAssistantSettingsSchema`.
- **Тип и репозиторий**:
  - в `Assistant` (`apps/api/src/entities/assistant/model/types.ts`) добавлено `contextTtlMinutes: number` (`assistantsRepository.getByKey` возвращает его автоматически);
  - в `assistantsRepository` (`apps/api/src/entities/assistant/api/assistants.repository.ts`) добавлен метод `updateContextTtl(key, contextTtlMinutes)`.
- **API-роуты** (`apps/api/src/app/routes/settings.routes.ts`, подключено в `apps/api/src/app/app.ts`):
  - `GET /api/assistant/settings` → `{ contextTtlMinutes }`;
  - `PATCH /api/assistant/settings` → валидирует `{ contextTtlMinutes }`, обновляет запись `main` ассистента через `withDbRetry`, возвращает `{ contextTtlMinutes }`;
  - в CORS (`apps/api/src/app/app.ts`) добавлен метод `"PATCH"`.
- **Тесты**:
  - `apps/api/tests/assistant-settings.test.ts` — проверка `GET`/`PATCH`, всех допустимых значений включая `0`, отклонения невалидных значений (`400`) и отсутствия ассистента (`503`);
  - в `apps/api/tests/assistant-run-persistence.test.ts` обновлён мок `assistants.getByKey`.

#### 2. Фронтенд (`apps/web`)

- **Типы и стор**:
  - в `apps/web/src/entities/settings/model/types.ts` старый enum `DialogContextTtl` / `DIALOG_CONTEXT_LABELS` заменён на числовые константы и типы `CONTEXT_TTL_DISABLED`, `DEFAULT_CONTEXT_TTL_MINUTES`, `CONTEXT_TTL_OPTIONS` (`60 | 180 | 300 | 480`), `CONTEXT_TTL_LABELS`, `ContextTtlMinutes`;
  - `dialogContextTtl` убран из клиентского `useSettingsStore` (`apps/web/src/entities/settings/model/store.ts`) и `UserSettings`, чтобы не дублировать серверное состояние.
- **API-клиент** (`apps/web/src/entities/settings/api/assistant-settings-api.ts`):
  - `fetchAssistantSettings()` (`GET ${getApiBaseUrl()}/api/assistant/settings`);
  - `updateAssistantContextTtl(contextTtlMinutes)` (`PATCH ${getApiBaseUrl()}/api/assistant/settings`).
- **Хук** (`apps/web/src/entities/settings/model/use-assistant-settings.ts`):
  - `useAssistantSettings()` на базе `SWR` (`key = "assistant-settings"`) с оптимистичным обновлением и откатом при ошибке (`rollbackOnError: true`), fallback на `180` минут.
- **UI** (`apps/web/src/views/settings/ui/settings-ai-page.tsx`):
  - удалён старый `<Select>` «Память диалога»;
  - добавлена карточка **«Использовать память»** с `Switch` (вкл/выкл, при выключении сохраняется `0`, при повторном включении возвращается последнее выбранное значение или `3 часа`) и группой radio-кнопок (`OptionCard`, `role="radio"`) на **`1 час` / `3 часа` / `5 часов` / `8 часов`**;
  - запись в `useAuditStore` выполняется только после успешного сохранения на сервере; ошибки загрузки/сохранения показываются пользователю.

### Следующий этап (не входит в текущее изменение)

- Добавить метод чтения активного контекста в `assistantContextRepository` с ленивой фильтрацией по `assistants.contextTtlMinutes`:
  - при `contextTtlMinutes === 0` — явный ранний возврат `[]` (память выключена);
  - при `contextTtlMinutes > 0` — брать до **`15`** последних записей со статусом `IN_CONTEXT` и `created_at >= now() - ttl`.
- Подключить этот метод при сборке запроса к агенту (архивация на записи остаётся по `CONTEXT_WINDOW_LIMIT = 20`).
