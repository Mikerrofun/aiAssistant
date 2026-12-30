---

**Дата:** 30.12.2026
**Теги:** #features #reminders #task-create #cache

---

## 1. Зачем

До реализации контура напоминаний таблица `reminders` в БД существовала, но не участвовала в работе приложения (упоминалась только при сбросе в `sync-projects-map.ts`). Форма задачи содержала визуальный блок напоминаний, значения из которого не гидрировались при редактировании и отбрасывались клиентом `tasks-api.ts`; глобальная настройка `reminderRule` на `/settings/notifications` существовала только в памяти стора. Агент `task.create` не извлекал напоминания и не получал текущее локальное время `HH:mm`, поэтому относительные сдвиги («через 2 часа») не имели точки отсчёта. Сторы `useTaskStore` и `useProjectStore` жили только в оперативной памяти и перезагружали полные списки при каждом открытии страниц.

После реализации:

- напоминания хранятся исключительно в таблице `reminders` (привязка `task_id → tasks.id ON DELETE CASCADE`, без дублирующих колонок в `tasks`);
- агент `task.create` извлекает черновик напоминания в `pending_actions.payload.reminder`, превью и возможный пропуск отображаются до подтверждения, а запись `tasks + reminders` выполняется атомарно при `confirm()`;
- доступны управление напоминаниями внутри задачи (`/tasks/new`, `/tasks/[id]`) и централизованный список активных `PENDING`-напоминаний на `/settings/notifications` (с удалением глобального `reminderRule`);
- утренняя сводка (`dailySummaryEnabled`, `dailySummaryTime`) читается и пишется в существующую таблицу `user_settings`;
- задачи и проекты кэшируются в `localStorage` с лёгкой проверкой актуальности через серверный `etag` (`/api/tasks/meta`, `/api/projects/meta`).

Вне текущей реализации: фоновый worker/cron доставки уведомлений, Telegram-отправка, голосовой синтез напоминаний, отдельный интент агента `reminder.create` для существующих задач, генерация `OVERDUE_3_DAYS`, серверная синхронизация `overdueControlEnabled` и настроек хранения файлов.

---

## 2. Где/что уже было

- **Схема БД:** в `apps/api/src/shared/db/schema/projects.ts` уже были таблица `reminders` (`task_id`, `kind`, `remind_at`, `status`, `sent_at`, `created_at`) и индексы `reminders_status_date_idx`, `reminders_task_idx`. В `apps/api/src/shared/db/schema/users.ts` уже существовала таблица `user_settings` с `timezone` (`'Europe/Moscow'`), `daily_summary_time` (`'08:00:00'`), `daily_summary_enabled` (`true`), `notifications_enabled` (`true`) и уникальным индексом `user_settings_user_id_unique_idx`.
- **Выбор основного пользователя:** `userSettingsRepository` переиспользует тот же паттерн, что и `billingRepository.getPrimaryUserBalance()` — `users.is_active = true`, сортировка `createdAt ASC, id ASC`, `limit(1)`.
- **Репозиторий настроек пользователя:** `apps/api/src/entities/user-settings/api/user-settings.repository.ts` уже существовал с методом `getTimezone()`; он сохранён и расширен методами чтения и обновления настроек основного пользователя.
- **Задачи и проекты:** переиспользуются `tasksRepository` (включая `normalizeDbTime`), `projectsRepository`, `parseValidIsoDate` и `parseValidTime` из `@/features/assistant/command-run`.
- **Промпт агента:** `apps/api/src/shared/db/seed.ts` загружает `agent_task_create` из `docs/Prompt/AgentTaskCreate.md` (runtime-вход) с автоматическим инкрементом `fileVersion`.
- **Черновики действий:** `pendingActionsRepository` сохраняет инвариант `1 assistant_run → 1 pending_action` (`findByRunId`). Вместо создания второй сущности в `pending_actions` черновик напоминания вложен в `TaskCreatePayload`.
- **Паттерн `persist` на клиенте:** `useReminderStore` построен по образцу `useBillingStore` (`createJSONStorage(() => localStorage)`, `partialize`, обновление только при явном открытии раздела). Переиспользуются примитивы `SegmentedTabs`, `CardList`, `Sheet`, `Chip`, `EmptyState`, `InfoNote`.
- **Отделение настроек ассистента:** существующий `/api/assistant/settings` (`contextTtlMinutes`) не смешивается с `/api/user/settings`.

---

## 3. Архитектура

### Структура модулей

```text
Assistant Reminder & Workspace Cache
├── Workspace Meta (API + Shared)     — единый агрегирующий запрос etag по tasks и projects
├── Reminder Domain (apps/api)
│   ├── model/types & config          — контракты, дефолты (09:00, Europe/Moscow, fallback -2 ч)
│   ├── lib/compute-remind-at         — чистая нормализация черновика и расчёт timestamptz
│   └── api/reminders.repository      — единственное место SQL-операций над таблицей reminders
├── User Settings Domain (apps/api)   — чтение/обновление user_settings основного пользователя
├── HTTP Routes (apps/api)
│   ├── reminders.routes              — CRUD-подмножество и отмена напоминаний
│   ├── user-settings.routes          — GET/PATCH /api/user/settings
│   ├── tasks.routes & projects.routes— /meta, батчевое прикрепление reminders, транзакции
│   └── pending-actions.routes        — patch с reminder и confirm с передачей timezone
├── Command-Run & Confirm (apps/api)
│   ├── task-create (prompt + handler)— передача текущего HH:mm, извлечение reminder из LLM
│   ├── validate-draft                — нормализация reminder, вывод dueDate из CUSTOM remindAt
│   └── pending-actions.repository    — атомарная транзакция tasks + reminders в confirm()
└── Frontend (apps/web)
    ├── entities/reminder             — типы, API, useReminderStore (persist), превью для UI
    ├── entities/task & project       — persist + syncTasks/syncProjects по meta.etag
    ├── entities/settings             — user-settings-api, удаление reminderRule, дефолт 08:00
    ├── features/task-form            — гидрация reminders[0], ввод CUSTOM (дата+время), подсказки
    ├── features/pending-action-review— превью/предупреждение о пропуске и правка в Sheet
    └── views/settings/notifications  — утренняя сводка из БД + подвкладка Напоминания
```

### Ответственность и контракты модулей

| Модуль / функция | Ответственность | Принимает → возвращает | Взаимодействия |
| --- | --- | --- | --- |
| `getWorkspaceMeta` | Собирает метку актуальности по обеим таблицам | `DbExecutor?` → `WorkspaceMeta` | Один raw SQL к `tasks` и `projects` |
| `normalizeReminderDraft` | Нормализует сырой объект черновика, отбрасывает `NONE` и невалидные значения | `unknown` → `ReminderDraft \| null` | Используется в `validate-draft`, `reminders.routes`, `tasks.routes`, `pending-actions.repository` |
| `computeRemindAt` | Считает итоговый UTC `Date` и `isApproximate`, отсеивает прошлое | `ComputeRemindAtInput` → `ComputedRemindAt \| null` | Вызывает `zonedDateTimeToUtc`, `getLocalDateKey`, `parseRemindAtIso` |
| `remindersRepository` | SQL-слой таблицы `reminders` (все пишущие методы принимают `DbExecutor`) | Входы создания/фильтрации → `ReminderRecord` / `ReminderWithTaskRecord[]` | Вызывает `computeRemindAt`, джойнит `tasks`, `projects`, `alias(projects)` |
| `userSettingsRepository` | Чтение/upsert `user_settings` активного пользователя | `UpdateUserSettingsInput` → `UserSettingsResponse` | Использует `users`, `userSettings`, `normalizeDbTime` |
| `hydrateReminderAndDueDate` | Выводит `dueDate` и `remindTime` из `CUSTOM.remindAt` при отсутствии срока | `{ dueDate, reminder, timezone }` → `{ dueDate, reminder }` | Вызывается в `validateTaskDraft` и `revalidateManualTaskDraft` |
| `pendingActionsRepository.confirm` | Атомарно применяет `task.create` + `reminder` под блокировкой строки | `(id, now?, timezone?)` → `ConfirmPendingActionResult` | `tasksRepository.create`, `remindersRepository.applyDraftForNewTask`, `listPendingByTaskIds` |
| `resolvePendingReminderPreview` | Клиентское зеркало `computeRemindAt` для карточки черновика | `{ reminder, dueDate, dueTime, nowMs? }` → `PendingReminderPreview \| null` | Используется в `PendingActionCard` |
| `useTaskStore` / `useProjectStore` | Кэш в `localStorage` и условный синк по `etag` | `syncTasks/syncProjects({ force? })` | `/api/tasks/meta`, `/api/projects/meta`, `fetchTasksApi`, `fetchProjectsApi` |
| `useReminderStore` | `persist`-стор активных напоминаний без автоопроса | `syncReminders`, `updateReminder`, `cancelReminder` | `reminders-api`, `useTaskStore.setTaskReminders` / `invalidateSyncMeta` |

### Жизненный цикл напоминания

```text
draft в pending_actions.payload (таблица reminders не затрагивается)
    ↓ confirm() / POST /api/tasks / POST /api/tasks/:taskId/reminders
    ├── computeRemindAt() === null → строка не создаётся
    └── computeRemindAt() != null  → PENDING
                                        ├── PATCH /api/reminders/:id → PENDING (обновлённый)
                                        ├── сдвиг dueDate/dueTime (только DAY_BEFORE / ON_DUE_DATE)
                                        │       → старая строка CANCELLED + новая PENDING (если > now)
                                        ├── POST /api/reminders/:id/cancel → CANCELLED (идемпотентно)
                                        ├── задача → COMPLETED / CANCELLED → CANCELLED
                                        └── (будущий worker) → SENT (cancel/patch → 409)
```

---

## 4. Реализация

### 4.1. Схема БД и миграция `0008`

В `apps/api/src/shared/db/schema/projects.ts` расширен `reminderKindEnum` и добавлена колонка `is_approximate`:

```ts
// apps/api/src/shared/db/schema/projects.ts
export const reminderKindEnum = pgEnum("reminder_kind", [
  "DAY_BEFORE",
  "ON_DUE_DATE",
  "CUSTOM",
  "OVERDUE_3_DAYS",
]);

export const reminders = pgTable("reminders", {
  /* ... */
  kind: reminderKindEnum("kind").notNull().default("CUSTOM"),
  remindAt: timestamp("remind_at", { withTimezone: true }).notNull(),
  isApproximate: boolean("is_approximate").notNull().default(false),
  status: reminderStatusEnum("status").notNull().default("PENDING"),
  /* ... */
});
```

Миграция `apps/api/drizzle/0008_reminders_and_is_approximate.sql` (зарегистрирована в `drizzle/meta/_journal.json` под `idx: 8`) безопасно пересобирает enum внутри одной транзакции Postgres через rename → create → `ALTER COLUMN ... USING CASE` → drop old: существующие значения `'DUE'` переводятся в `'ON_DUE_DATE'`, default `'CUSTOM'` восстанавливается.

Таблицы `tasks` и `users` не изменялись. В `reminders` нет колонок `remind_time` и `offset_minutes` — хранится только вычисленный `remind_at` (`timestamptz`) и `is_approximate`.

### 4.2. Метка актуальности `meta` и кэширование сторов

В `apps/api/src/shared/db/workspace-meta.ts` один агрегирующий SQL-запрос без join-ов и сортировок собирает четыре значения — они включают обе таблицы, потому что архивация проекта скрывает его задачи без обновления `tasks.updated_at`, а ответ списка проектов содержит счётчики активных задач:

```ts
// apps/api/src/shared/db/workspace-meta.ts
export async function getWorkspaceMeta(executor: DbExecutor = getDb()): Promise<WorkspaceMeta> {
  const result = await executor.execute(sql`
    SELECT
      (SELECT MAX(updated_at) FROM tasks WHERE is_active = true) AS tasks_max_updated_at,
      (SELECT COUNT(*)::int FROM tasks WHERE is_active = true) AS active_tasks_count,
      (SELECT MAX(updated_at) FROM projects) AS projects_max_updated_at,
      (SELECT COUNT(*)::int FROM projects) AS projects_count
  `);
  /* ...формирует etag как "${tasksMaxUpdatedAt ?? 'none'}:${activeTasksCount}:${projectsMaxUpdatedAt ?? 'none'}:${projectsCount}" */
}
```

Роуты `GET /api/tasks/meta` и `GET /api/projects/meta` зарегистрированы строго до параметрических `/:id`. Опциональный `If-None-Match` / `304` не добавлялся.

На клиенте `useTaskStore` (`ai-assistant:tasks:v1`) и `useProjectStore` (`ai-assistant:projects:v1`) оборачиваются в Zustand `persist` с `partialize`, сохраняющим только список сущностей и `syncMeta: { etag, checkedAt }` (временные флаги `loading`, `loaded`, `error` не персистятся). TTL в обоих сторах — `25_000` мс (`TASKS_SYNC_TTL_MS`, `PROJECTS_SYNC_TTL_MS` в `model/config.ts`).

Логика `syncTasks({ force })` и `syncProjects({ force })`:

- при активном запросе (`loading === true`) повторный вызов игнорируется;
- если `!force`, `syncMeta.etag !== null` и с `checkedAt` прошло меньше `25_000` мс — запрос не выполняется;
- иначе запрашивается `/meta`: при совпадении `etag` обновляется только `checkedAt`, при расхождении загружается полный список (`fetchTasksApi()` / `fetchProjectsApi(true)`) и обновляются данные + `syncMeta`.

После локальных мутаций (`createTask`, `updateTask`, `setTaskStatus`, `toggleTask`, `setPriority`, `createProject`, `updateProject`, `setArchived`) стор кладёт ответ API напрямую в массив и сбрасывает `syncMeta.checkedAt = 0` без фонового refetch. На `document.visibilitychange` (`visible`) в `apps/web/src/widgets/app-shell/ui/app-shell.tsx` вызываются `syncTasks({ force: true })` и `syncProjects({ force: true })`.

На страницах `tasks-page.tsx` и `projects-page.tsx` спиннер показывается только если `!loaded` и кэш пуст (`length === 0`); вкладки `/tasks` остались прежними (`Сегодня | Завтра | Просрочено`).

### 4.3. Расчёт времени и нормализация (`compute-remind-at.ts`)

Константы вынесены в `apps/api/src/entities/reminder/model/config.ts`: `DEFAULT_REMINDER_TIME = "09:00"`, `DEFAULT_REMINDER_TIMEZONE = "Europe/Moscow"`, `DAY_BEFORE_TODAY_FALLBACK_HOURS = 2`, `AUTO_RECALC_REMINDER_KINDS = ["DAY_BEFORE", "ON_DUE_DATE"]`.

**`normalizeReminderDraft(raw)`** проверяет допустимый `kind` (без учёта регистра), приводит `NONE` к `null`, валидирует `remindTime` (`HH:mm[:ss]`) и `remindAt` (ISO-8601 с `Z`/`±HH:mm` либо локальный `YYYY-MM-DDTHH:mm`). Для `CUSTOM` при отсутствии одновременно `remindAt` и `remindTime` возвращает `null`.

**`zonedDateTimeToUtc(isoDate, timeHm, timeZone)`** переводит локальную дату и время в UTC через `Intl.DateTimeFormat` с двухпроходной поправкой смещения (устойчиво к границам DST). `parseRemindAtIso` для строк с оффсетом использует `new Date(trimmed)`, для локальных `YYYY-MM-DDTHH:mm` — `zonedDateTimeToUtc`.

```ts
// apps/api/src/entities/reminder/lib/compute-remind-at.ts
export function computeRemindAt(input: ComputeRemindAtInput): ComputedRemindAt | null {
  const { draft } = input;
  if (!draft || draft.kind === "NONE") return null;

  const now = input.now ?? new Date();
  const timezone = resolveTimeZone(input.timezone);
  const defaultTime = parseValidTimeHm(input.defaultTime) ?? DEFAULT_REMINDER_TIME;
  const fallbackHours = input.fallbackHours ?? DAY_BEFORE_TODAY_FALLBACK_HOURS;
  const dueDate = parseValidIsoDate(input.dueDate);
  const dueTime = parseValidTimeHm(input.dueTime);
  const remindTime = parseValidTimeHm(draft.remindTime);

  let result: ComputedRemindAt | null = null;

  if (draft.kind === "DAY_BEFORE") {
    if (!dueDate) return null;
    const todayKey = getLocalDateKey(now, timezone);
    const dayBeforeDate = shiftIsoDate(dueDate, -1);
    const candidate = zonedDateTimeToUtc(dayBeforeDate, remindTime ?? defaultTime, timezone);

    if (dueDate === todayKey || !candidate || candidate.getTime() <= now.getTime()) {
      if (!dueTime) return null;
      const dueDateTime = zonedDateTimeToUtc(dueDate, dueTime, timezone);
      if (!dueDateTime) return null;
      const fallback = new Date(dueDateTime.getTime() - fallbackHours * 3_600_000);
      if (fallback.getTime() <= now.getTime()) return null;
      return { kind: "DAY_BEFORE", remindAt: fallback, isApproximate: draft.isApproximate === true };
    }

    result = {
      kind: "DAY_BEFORE",
      remindAt: candidate,
      isApproximate: draft.isApproximate === true || !remindTime,
    };
  } else if (draft.kind === "ON_DUE_DATE") {
    if (!dueDate) return null;
    const candidate = zonedDateTimeToUtc(dueDate, remindTime ?? dueTime ?? defaultTime, timezone);
    if (!candidate) return null;
    result = {
      kind: "ON_DUE_DATE",
      remindAt: candidate,
      isApproximate: draft.isApproximate === true || (!remindTime && !dueTime),
    };
  } else if (draft.kind === "CUSTOM") {
    const explicit = parseRemindAtIso(draft.remindAt, timezone);
    if (explicit) {
      result = { kind: "CUSTOM", remindAt: explicit, isApproximate: draft.isApproximate === true };
    } else if (dueDate && remindTime) {
      const candidate = zonedDateTimeToUtc(dueDate, remindTime, timezone);
      if (candidate) {
        result = { kind: "CUSTOM", remindAt: candidate, isApproximate: draft.isApproximate === true };
      }
    }
  }

  if (!result || result.remindAt.getTime() <= now.getTime()) return null;
  return result;
}
```

Ключевые правила расчёта:

- `DAY_BEFORE`: на `dueDate - 1 день` в `remindTime ?? 09:00`; если `remindTime` не задан, `isApproximate = true`. Если `dueDate` выпадает на сегодня в `timezone` или вчерашний слот уже в прошлом, используется fallback `dueDate + dueTime - 2 часа` (только при наличии `dueTime` и результате `> now`).
- `ON_DUE_DATE`: в `remindTime ?? dueTime ?? 09:00`; если не заданы ни `remindTime`, ни `dueTime`, `isApproximate = true`.
- `CUSTOM`: приоритет у явного `remindAt`; если его нет, собирается `dueDate + remindTime`.
- Любой итоговый момент с `remindAt <= now` отбрасывается (`null`). Относительного поля `offsetMinutes` в модели нет.

### 4.4. Репозиторий напоминаний (`reminders.repository.ts`)

`apps/api/src/entities/reminder/api/reminders.repository.ts` — единственное место SQL-операций над `reminders`.

- **`listPendingByTaskIds(taskIds, executor)`**: один запрос `inArray(reminders.taskId, taskIds)` + `status = "PENDING"`, сортировка `remind_at ASC, created_at ASC`, возвращает `Map<string, ReminderRecord[]>`.
- **`listWithTaskDetails(filter, executor)`**: `innerJoin` с `tasks`, `innerJoin` с `projects`, `leftJoin` с `alias(projects, "parent_project")`. Всегда применяет фильтр `tasks.isActive = true`, `projects.isActive = true`, `projects.archivedAt IS NULL` и `(projects.parentId IS NULL OR (parent.isActive = true AND parent.archivedAt IS NULL))`. При отсутствии `taskId` и явного `status` фильтрует по `status = "PENDING"`.
- **`update(executor, id, patch)`**: допускает обновление только `PENDING` (в `WHERE` продублировано условие `status = "PENDING"`, иначе `409 reminder_not_editable`).
- **`cancelById(executor, id)`**: идемпотентно для `CANCELLED`, переводит `PENDING → CANCELLED`, для `SENT` выбрасывает `409 reminder_already_sent`.
- **`cancelPendingByTaskId(executor, taskId, kinds?)`**: массово переводит `PENDING`-записи задачи в `CANCELLED` (с опциональным фильтром по `kinds`).
- **`applyDraftForNewTask(executor, input)`**: вызывает `computeRemindAt` и создаёт запись `PENDING`, только если результат не `null`.
- **`syncAutoRemindersForTask(executor, input)`**: выбирает `PENDING`-напоминания задачи с `kind IN ('DAY_BEFORE', 'ON_DUE_DATE')`, переводит их в `CANCELLED` и заново вызывает `computeRemindAt` с новыми `dueDate`/`dueTime`, создавая новые `PENDING`-строки только для валидных моментов `> now`. `CUSTOM` и `OVERDUE_3_DAYS` не затрагиваются. Поскольку в таблице `reminders` нет колонки `remind_time`, при пересчёте используется `draft = { kind, isApproximate }` (то есть `DAY_BEFORE` возвращается к `09:00` либо к fallback `-2 ч`, а `ON_DUE_DATE` — к `dueTime ?? 09:00`).

### 4.5. HTTP API и связь с задачами/проектами

**Напоминания (`apps/api/src/app/routes/reminders.routes.ts`):**

| Эндпоинт | Поведение | Основные ошибки |
| --- | --- | --- |
| `GET /api/reminders` | Фильтры `taskId`, `status`; без `taskId` и `status` возвращает `PENDING`. Исключает задачи архивных проектов и подпроектов. Возвращает напоминание + `taskTitle`, `taskDueDate`, `taskDueTime`, `taskStatus`, `projectId`, `projectName`, `parentProjectId`, `parentProjectName` | `404 invalid_task_id`, `400 invalid_query` |
| `POST /api/tasks/:taskId/reminders` | Принимает `kind`, `remindAt`, `remindTime`, `isApproximate`. Проверяет активность задачи (`isActive = true`, `status = "IN_PROGRESS"`), считает `computeRemindAt` в `timezone` из `userSettingsRepository` | `404 task_not_found`, `400 task_not_active`, `400 invalid_reminder`, `400 reminder_in_past` |
| `PATCH /api/reminders/:id` | Редактирует `PENDING`-запись. При переданном `remindAt` парсит его напрямую; при смене `kind`/`remindTime` пересчитывает через `computeRemindAt` относительно текущей задачи | `404 reminder_not_found`, `409 reminder_not_editable`, `400 invalid_reminder_time`, `400 reminder_in_past` |
| `POST /api/reminders/:id/cancel` | Идемпотентно отменяет `PENDING → CANCELLED` | `404 reminder_not_found`, `409 reminder_already_sent` |

**Интеграция с `tasks.routes.ts` и `projects.routes.ts`:**

- `GET /api/tasks`, `GET /api/tasks/:id` и `GET /api/projects/:id` (`detail.tasks`) батчево прикрепляют сериализованные `PENDING`-напоминания в поле `reminders`.
- `POST /api/tasks` принимает необязательное `reminder`; в одной транзакции создаёт задачу и (при `status === "IN_PROGRESS"` и валидном черновике) вызывает `remindersRepository.applyDraftForNewTask`.
- `PATCH /api/tasks/:id` выполняется в транзакции: `tasksRepository.findById(params.id, tx)` принимает `executor`, чтобы читать состояние внутри `tx`. Если задача переведена в `COMPLETED`/`CANCELLED`, отменяются все `PENDING`-напоминания; иначе, если изменились `dueDate` или `dueTime`, вызывается `syncAutoRemindersForTask`.
- `POST /api/tasks/:id/status` в транзакции обновляет статус и при `COMPLETED`/`CANCELLED` вызывает `cancelPendingByTaskId`. При возврате в `IN_PROGRESS` ранее отменённые напоминания не восстанавливаются.

**Настройки пользователя (`apps/api/src/app/routes/user-settings.routes.ts` и `user-settings.repository.ts`):**

- `GET /api/user/settings` возвращает `{ dailySummaryEnabled, dailySummaryTime, timezone, notificationsEnabled }` (время в формате `HH:mm`; если строки в `user_settings` нет — дефолты с `dailySummaryTime: "08:00"` и `timezone: "Europe/Moscow"`).
- `PATCH /api/user/settings` валидирует boolean-поля и `dailySummaryTime` через `parseValidTime`, проверяет IANA-таймзону через `Intl.DateTimeFormat`, делает `insert` или `update` по `userId` основного активного пользователя. При отсутствии активного пользователя в БД выбрасывает `503 user_not_configured`.

### 4.6. Агент (`task.create`), валидация черновика и атомарный `confirm()`

**Контекст времени и промпт:** в `apps/api/src/features/assistant/command-run/handlers/task-create/index.ts` функция `buildTaskCreateUserMessage` добавляет перед календарём строку `Текущие дата и время: YYYY-MM-DD HH:mm (timezone)` (`formatCurrentLocalTime`), чтобы LLM имела точную опорную точку для относительных сдвигов вроде «через 2 часа». В `docs/Prompt/AgentTaskCreate.md` добавлено правило извлечения поля `reminder` (`kind: "none" | "day_before" | "on_due_date" | "custom"`, `remindAt`, `remindTime`, `isApproximate` либо `null`), правило не выдумывать напоминания без упоминания и не заполнять `reminder` ценой уточнений, а также правило ставить `dueDate` на дату напоминания при относительном сдвиге без отдельного срока. Для лекарств и добавок сохранён запрет менять или выдумывать кратность/время.

**Zod-схема ответа LLM** (`apps/api/src/features/assistant/command-run/model/schemas.ts`): `reminderDraftLlmSchema` нормализует `kind` в нижнем регистре, переводит `none` / отсутствие в `null`, остальные значения приводит к верхнему регистру (`DAY_BEFORE | ON_DUE_DATE | CUSTOM`).

**Гидрация `dueDate` и `remindTime` в `validate-draft.ts`:**

```ts
// apps/api/src/features/assistant/command-run/handlers/task-create/validate-draft.ts
function hydrateReminderAndDueDate(input: {
  dueDate: string | null;
  reminder: ReminderDraft | null;
  timezone: string;
}): { dueDate: string | null; reminder: ReminderDraft | null } {
  let dueDate = input.dueDate;
  let reminder = input.reminder;

  if (reminder?.kind === "CUSTOM" && reminder.remindAt) {
    const parsedRemindAt = parseRemindAtIso(reminder.remindAt, input.timezone);
    if (parsedRemindAt) {
      if (!dueDate) {
        dueDate = getLocalDateKey(parsedRemindAt, input.timezone);
      }
      if (!reminder.remindTime) {
        reminder = {
          ...reminder,
          remindTime: formatLocalTimeHm(parsedRemindAt, input.timezone),
        };
      }
    }
  }

  return { dueDate, reminder };
}
```

Оба пути — `validateTaskDraft` (после LLM) и `revalidateManualTaskDraft` (после `PATCH /api/pending-actions/:id`) — принимают `timezone` (дефолт `Europe/Moscow`), нормализуют `reminder` и прогоняют `hydrateReminderAndDueDate`. Отсутствие `reminder` никогда не добавляется в `missingFields`. Если пользователь не указал `dueDate`, а напоминание имеет тип `DAY_BEFORE`/`ON_DUE_DATE`, правило сохраняется в `payload.reminder` и применяется после того, как пользователь вручную заполнит `dueDate`.

**Атомарное подтверждение (`pending-actions.repository.ts`):** `asTaskCreatePayload` нормализует `raw.reminder` через `normalizeReminderDraft` (старые записи без поля `reminder` трактуются как `null`). Пока действие в `PENDING` или `NEEDS_CLARIFICATION`, в таблицу `reminders` ничего не пишется.

```ts
// apps/api/src/entities/pending-action/api/pending-actions.repository.ts
const createdTask = await tasksRepository.create(tx, { /* ... */ });

const createdReminder =
  payload.reminder && payload.reminder.kind !== "NONE"
    ? await remindersRepository.applyDraftForNewTask(tx, {
        taskId: createdTask.id,
        draft: payload.reminder,
        dueDate: createdTask.dueDate,
        dueTime: createdTask.dueTime,
        now,
        timezone,
      })
    : null;

const [updatedAction] = await tx
  .update(pendingActions)
  .set({ status: "APPLIED", resultEntityId: createdTask.id, resolvedAt: now, updatedAt: now })
  .where(eq(pendingActions.id, id))
  .returning();
```

`pending-actions.routes.ts` передаёт в `confirm()` текущий `timezone` из `userSettingsRepository.getTimezone()`. При повторном вызове для `locked.status === "APPLIED"` напоминание не создаётся заново — к существующей задаче подтягиваются актуальные `PENDING`-напоминания через `listPendingByTaskIds`.

### 4.7. Клиентский слой (`entities/reminder`, формы, карточка подтверждения, настройки)

- **`apps/web/src/entities/reminder/model/config.ts`**: ключ `ai-assistant:reminders:v1`, подписи видов, конвертация `toMskDateAndTimeInputs(iso)`, валидация `buildAndValidateCustomRemindAt(date, time, nowMs)` (формат `YYYY-MM-DD` + `HH:mm`, оффсет `+03:00`, проверка `> now`) и **`resolvePendingReminderPreview`** — клиентское зеркало `computeRemindAt`, возвращающее либо `{ willCreate: true, kind, remindAtIso, isApproximate }`, либо `{ willCreate: false, kind, reason }`.
- **`apps/web/src/entities/reminder/model/store.ts`**: `useReminderStore` с `persist` (`reminders`, `lastSyncedAt`). `syncReminders()` вызывается только при переходе на подвкладку `Напоминания` в `/settings/notifications`. Методы `updateReminder` и `cancelReminder` после ответа API обновляют локальный список и синхронно обновляют `task.reminders` в `useTaskStore` (либо вызывают `invalidateSyncMeta()`, если задачи нет в кэше).
- **`apps/web/src/entities/task/`**: в `Task` добавлен массив `reminders?: Reminder[]`, в `TaskInput` — `reminder?: ReminderDraft | null`; старые поля `reminder`/`reminderTime` и `TASK_REMINDER_LABELS` удалены из `entities/task/model/types.ts`. `createTaskApi` передаёт `reminder`, если `kind !== "NONE"`. `TaskItem` отображает ближайшее `PENDING`-напоминание из `task.reminders`.
- **`apps/web/src/features/task-form/ui/task-form.tsx`**: при `mode === "edit"` гидрируется первое активное напоминание (`status === "PENDING" && kind !== "OVERDUE_3_DAYS"`). Для `CUSTOM` используются два поля (дата + время) с валидацией через `buildAndValidateCustomRemindAt`. При `dueDate === getTodayKey()` и `DAY_BEFORE` выводится подсказка про fallback `-2 ч` (или отсутствие создания без `dueTime`). При `mode === "create"` напоминание уходит внутри `POST /api/tasks`. При `mode === "edit"` сначала выполняется `PATCH /api/tasks/:id`, затем (только если `status === "IN_PROGRESS"`) при необходимости вызывается `cancelReminderApi`, `updateReminderApi` или `createTaskReminderApi` и обновляется `useTaskStore.setTaskReminders`.
- **`apps/web/src/features/pending-action-review/`**: `PendingActionCard` рендерит результат `resolvePendingReminderPreview` — либо синий чип с датой/временем и пометкой `приблизительно`, либо жёлтый чип с причиной пропуска (`Укажите дату задачи для расчёта`, `Не создастся: сегодня без времени задачи`, `Не создастся: за 2 ч до срока уже в прошлом`, и т. п.). `PendingActionEditSheet` добавляет селект типа напоминания и поля даты+времени для `CUSTOM`. В `agent-page.tsx` после `confirmPendingAction` вызываются `upsertCreatedTask(result.createdEntity)` (или `invalidateTasksSyncMeta()`) и `invalidateProjectsSyncMeta()`.
- **`apps/web/src/views/settings/ui/settings-notifications-page.tsx`**: удалена карточка `reminderRule` (сам тип `ReminderRule`, `REMINDER_RULE_LABELS` и поле в `useSettingsStore` вычищены; дефолт `morningSummaryTime` приведён к значению БД `"08:00"`). Блок «Утренняя сводка» загружается из `GET /api/user/settings` при монтировании и сохраняет правки через `PATCH /api/user/settings` с откатом локального значения и выводом ошибки при сбое. `SegmentedTabs` переключает подвкладки `Настройки | Напоминания`. На подвкладке `Напоминания` выводится `CardList` без сортировок (порядок задаёт API `remind_at ASC`), название задачи ведёт на `/tasks/[taskId]`, действия `Изменить` (в `Sheet` с полями даты+времени и валидацией `> now`, сохраняет как `kind: "CUSTOM"`, `isApproximate: false`) и `Отменить`.

---

## 5. Потоки данных

### 5.1. Синхронизация кэша задач и проектов

```text
Открытие /tasks или /projects (или visibilitychange → visible с force: true)
    ↓
useTaskStore.syncTasks(options) / useProjectStore.syncProjects(options)
    ├── loading === true → выход
    ├── !force && etag !== null && (now - checkedAt < 25_000) → выход (0 запросов)
    ↓
GET /api/tasks/meta или /api/projects/meta → getWorkspaceMeta()
    ├── etag совпал → обновить только checkedAt
    └── etag отличается / кэш пуст
            ↓
        GET /api/tasks или /api/projects?includeArchived=true
            ↓ запись в стор + persist в localStorage
        обновить list, syncMeta { etag, checkedAt }
```

### 5.2. Создание задачи с напоминанием через агента

```text
Голос / текст → ValidationRun → CommandRun
    ↓
taskCreateHandler.propose()
    ├── buildTaskCreateUserMessage() добавляет "Текущие дата и время" + календарь + проекты
    └── LLM → taskCreateLlmOutputSchema (kind → DAY_BEFORE | ON_DUE_DATE | CUSTOM | null)
    ↓
validateTaskDraft(draft, ..., now, timezone)
    ├── normalizeReminderDraft()
    └── hydrateReminderAndDueDate() (если !dueDate && CUSTOM.remindAt → вывести dueDate и remindTime)
    ↓
pendingActionsRepository.create() → pending_actions (таблица reminders пуста)
    ↓
PendingActionCard
    └── resolvePendingReminderPreview() → чип с датой/(приблизительно) или предупреждение о пропуске
    ↓ (опционально) правка в PendingActionEditSheet
PATCH /api/pending-actions/:id → revalidateManualTaskDraft() → обновление payload и превью
    ↓ нажатие «Подтвердить»
POST /api/pending-actions/:id/confirm
    ↓ userSettingsRepository.getTimezone() → pendingActionsRepository.confirm(id, now, timezone)
    └── DB transaction (FOR UPDATE pending_actions)
            ├── tasksRepository.create(tx, ...)
            ├── remindersRepository.applyDraftForNewTask(tx, ...) → computeRemindAt()
            │       ├── null → 0 строк в reminders
            │       └── != null → INSERT INTO reminders (status=PENDING)
            └── UPDATE pending_actions SET status='APPLIED', result_entity_id=task.id
    ↓
agent-page.tsx → upsertCreatedTask(createdEntity) + invalidateProjectsSyncMeta()
```

### 5.3. Ручное создание и редактирование задачи

```text
Создание (/tasks/new)
    ↓ TaskForm.handleSubmit()
createTaskApi(input + reminder) → POST /api/tasks
    └── DB transaction: tasksRepository.create(tx) + remindersRepository.applyDraftForNewTask(tx)
    ↓
useTaskStore (upsert + syncMeta.checkedAt = 0)

Редактирование (/tasks/[id])
    ↓ TaskForm.handleSubmit()
updateTask(taskId, input) → PATCH /api/tasks/:id
    └── DB transaction:
            ├── tasksRepository.update(tx)
            ├── COMPLETED / CANCELLED → cancelPendingByTaskId(tx)
            └── смена dueDate / dueTime → syncAutoRemindersForTask(tx) (только DAY_BEFORE / ON_DUE_DATE)
    ↓ если status === IN_PROGRESS
    ├── NONE при наличии reminder → cancelReminderApi(id)
    ├── изменён существующий → updateReminderApi(id, patch)
    └── создан новый → createTaskReminderApi(taskId, draft)
    ↓
useTaskStore.setTaskReminders(taskId, nextReminders)
```

### 5.4. Подвкладка «Напоминания» и «Утренняя сводка» (`/settings/notifications`)

```text
Монтирование /settings/notifications
    └── GET /api/user/settings → заполнение morningSummaryEnabled/Time
        └── изменение тумблера или валидного HH:mm → PATCH /api/user/settings (при ошибке откат)

Переход на подвкладку «Напоминания»
    └── useReminderStore.syncReminders() (из localStorage показывается сразу)
            ↓
        GET /api/reminders?status=PENDING (без архивных проектов и их подпроектов)
            ├── «Изменить» → Sheet (дата+время, > now) → PATCH /api/reminders/:id (kind=CUSTOM)
            │       → обновление useReminderStore + useTaskStore
            └── «Отменить» → POST /api/reminders/:id/cancel
                    → удаление из useReminderStore + обновление useTaskStore
```

---

## 6. Граничные случаи и обработка ошибок

- **Относительное время без отдельного срока («напомни через 2 часа…»):** без `hydrateReminderAndDueDate` черновик оставался с `dueDate = null` и статусом `NEEDS_CLARIFICATION`, что блокировало кнопку «Подтвердить». Сейчас при `CUSTOM` с валидным `remindAt` выводится локальный `dueDate` (и недостающий `remindTime`), благодаря чему черновик сразу становится `PENDING`.
- **Отсутствие `dueDate` при `DAY_BEFORE` / `ON_DUE_DATE` в черновике:** правило не удаляется, а ждёт в `pending_actions.payload.reminder`. После ручного ввода `dueDate` через `PATCH /api/pending-actions/:id` превью пересчитывается и `confirm()` создаёт строку в `reminders`.
- **Пропуск создания напоминания (прошлое или `сегодня` без `dueTime`):** `computeRemindAt` возвращает `null` — задача всё равно создаётся, но строка в `reminders` не пишется. На `PendingActionCard` до подтверждения выводится жёлтый чип с причиной. Для уже созданной задачи с пропущенным напоминанием последующее добавление `dueDate`/`dueTime` через `PATCH /api/tasks/:id` напоминание задним числом не создаёт (нет сохранённого правила в `tasks`).
- **Перенос времени/даты задачи при фразах «за N часов до встречи» и точном `remindTime`:** поля `offset_minutes` и отдельной колонки `remind_time` в таблице `reminders` нет. Фразы вроде «завтра в 15:00, напомни за 2 часа» сохраняются как `CUSTOM` с фиксированным `remindAt` (`13:00`) и при переносе `dueTime` с `15:00` на `17:00` не сдвигаются. Исключение — fallback `−2 ч` для `dueDate === сегодня` + `DAY_BEFORE`. У `DAY_BEFORE` / `ON_DUE_DATE` с явным `remindTime` до `confirm()` время сохраняется при смене `dueDate`; после `confirm()` `syncAutoRemindersForTask` пересчитывает `DAY_BEFORE` от `09:00` (или `−2 ч` для сегодня), а `ON_DUE_DATE` — от `dueTime ?? 09:00`.
- **Неявная приблизительность:** при `DAY_BEFORE` / `ON_DUE_DATE` без времени в `payload.reminder` может лежать `isApproximate: false`; и `computeRemindAt`, и `resolvePendingReminderPreview` выставляют `isApproximate: true` на основе отсутствия времени, поэтому карточка до `confirm()` и запись после него согласованы.
- **Идемпотентность и блокировка `confirm()`:** транзакция берёт `FOR UPDATE` на строку `pending_actions`. Повторный вызов для `APPLIED` не создаёт дубль задачи и напоминания; просроченный черновик переводится в `EXPIRED` с `409`; `NEEDS_CLARIFICATION` или неполный payload возвращают `400 pending_action_incomplete`; архивный проект или архивный родительский проект возвращают `400 invalid_project`.
- **Архивные проекты в `GET /api/reminders`:** задачи из архивных проектов и подпроектов с архивным родителем исключаются на уровне SQL всегда, без параметров отключения.
- **Недопустимые переходы статусов напоминаний:** `PATCH /api/reminders/:id` для `SENT`/`CANCELLED` возвращает `409 reminder_not_editable`; `POST /api/reminders/:id/cancel` для `SENT` возвращает `409 reminder_already_sent`, для `CANCELLED` возвращает `200` (идемпотентно). Создание/обновление напоминания для задачи не в `IN_PROGRESS` возвращает `400 task_not_active`.
- **Старые `pending_actions`:** записи без ключа `reminder` в JSONB-payload безопасно нормализуются в `null` в `asTaskCreatePayload` и успешно подтверждаются.
- **Некорректный формат времени и сбои `user_settings`:** `PATCH /api/user/settings` отклоняет невалидное `HH:mm` (`400 invalid_time`); `SettingsNotificationsPage` валидирует ввод локально до отправки и при сетевой/серверной ошибке откатывает тумблер или время к предыдущему значению.
- **Ошибки синка сторов:** при падении `/api/tasks/meta`, `/api/projects/meta` или `GET /api/reminders` ранее сохранённые в `localStorage` данные остаются на экране, пользователю показывается `InfoNote` с текстом ошибки.
