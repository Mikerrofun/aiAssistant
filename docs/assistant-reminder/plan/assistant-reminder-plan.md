# Assistant Reminder & Tasks/Projects Cache — план реализации

**Статус:** план реализации для отдельного агента/разработчика, не реализовано.  
**Область:**
1. Кэширование задач и проектов в `localStorage` (`persist`) с лёгкой проверкой актуальности по серверной метке (`meta`), без лишних полных запросов к БД.
2. Полноценный контур напоминаний с единым источником правды в таблице `reminders` (без дублирования колонок в `tasks`), отдельным доменом `entities/reminder` и API-ручками `/api/reminders`.
3. Извлечение напоминания в `task.create` (хранение черновика в `pending_actions.payload`) и атомарная запись пары `tasks` + `reminders` при подтверждении.
4. Отображение и управление напоминаниями:
   - внутри карточки/формы каждой задачи (`/tasks/[id]` и создание `/tasks/new`);
   - на странице настроек «Уведомления и расписания» (`/settings/notifications`) в отдельной подвкладке активных напоминаний (`persist` по паттерну баланса/истории, обновление только при открытии подвкладки), с **удалением** глобального поля «Напоминание о сроке задачи» (`reminderRule`);
5. Синхронизация настройки утренней сводки (`dailySummaryEnabled`, `dailySummaryTime`) со **существующей** таблицей `user_settings` (без добавления дублирующей колонки в `users` и без реализации крона).  
   Вкладка `/tasks` остаётся с тремя фильтрами (`Сегодня | Завтра | Просрочено`) — четвёртый фильтр туда **не добавляется**.

**Вне скоупа этого плана:**
- фоновый worker / cron-отправка уведомлений, утренних сводок и доставка в Telegram;
- генерация и отправка голосовых напоминаний;
- отдельный интент агента `reminder.create` для добавления напоминаний к *уже существующим* задачам (под него закладывается общий `remindersRepository` и HTTP-ручки);
- автоматическая генерация/отправка системных `OVERDUE_3_DAYS`;
- синхронизация `overdueControlEnabled` и настроек хранения истории/файлов (не относящихся к `user_settings`).

---

## 1. Контекст проекта: что изучить перед работой

### Бэкенд (`apps/api/`)
- `src/shared/db/schema/projects.ts` — определения таблиц `projects`, `tasks`, `reminders` и enum-ов `reminderKindEnum`, `reminderStatusEnum`. Таблица `reminders` уже существует (`task_id → tasks.id ON DELETE CASCADE`, `kind`, `remind_at timestamptz NOT NULL`, `status`, `sent_at`, `created_at`, индексы `reminders_status_date_idx` и `reminders_task_idx`).
- `src/shared/db/schema/users.ts` — таблицы `users` и `user_settings` (`user_id → users.id ON DELETE CASCADE`, уникальный индекс `user_settings_user_id_unique_idx`, колонки `timezone` `'Europe/Moscow'`, `daily_summary_time` `'08:00:00'`, `daily_summary_enabled` `true`, `notifications_enabled` `true`). Отдельную колонку времени сводки в `users` добавлять **не нужно** — оно уже есть в `user_settings`.
- `src/entities/billing/api/billing.repository.ts` — эталонный способ выбора основного активного пользователя (`isActive = true`, сортировка по `createdAt ASC, id ASC`, `limit(1)`). Переиспользовать этот же подход при чтении/записи `user_settings`.
- `src/app/routes/settings.routes.ts` — существующий роут настроек ассистента (`/api/assistant/settings` для `contextTtlMinutes`). Не смешивать с `user_settings` — добавить отдельные ручки `/api/user/settings`.
- `drizzle/meta/_journal.json` — последняя миграция `0007_users_balance_and_run_billing`, следующая должна получить индекс `0008`.
- `src/scripts/sync-projects-map.ts` — единственное текущее место, где упоминается таблица `reminders` (`tx.delete(reminders)` при сбросе).
- `src/app/app.ts` — точка регистрации всех роутов Fastify.
- `src/entities/task/api/tasks.repository.ts` и `src/entities/task/model/types.ts` — операции чтения/записи задач, `normalizeDbTime`, `countActiveByProject`.
- `src/app/routes/tasks.routes.ts` — эндпоинты `GET/POST /api/tasks`, `GET/PATCH /api/tasks/:id`, `POST /api/tasks/:id/status`, валидация дат/времени (`parseValidIsoDate`, `parseValidTime`).
- `src/app/routes/projects.routes.ts` — `GET /api/projects` (возвращает счётчики `activeTasksCount` и `treeActiveTasksCount`, вычисляемые по `tasks`) и `GET /api/projects/:id` (возвращает `detail.tasks`).
- `src/entities/pending-action/model/types.ts` и `src/entities/pending-action/api/pending-actions.repository.ts` — контракт `TaskCreatePayload`, парсер `asTaskCreatePayload`, `findByRunId`, `updateDraft` и транзакционный `confirm()`.
- `src/app/routes/pending-actions.routes.ts` — `patchPendingActionSchema`, `PATCH /api/pending-actions/:id` и `POST /api/pending-actions/:id/confirm`.
- `src/features/assistant/command-run/model/schemas.ts` — `taskCreateLlmOutputSchema` (Zod-схема ответа LLM).
- `src/features/assistant/command-run/model/types.ts` — `TaskCreateLlmOutput`, `CommandProposal`, `ActionHandler`.
- `src/features/assistant/command-run/handlers/task-create/index.ts` и `validate-draft.ts` — `taskCreateHandler`, `validateTaskDraft`, `revalidateManualTaskDraft`.
- `src/shared/db/seed.ts` — `loadAgentTaskCreatePrompt`, загрузка промпта `agent_task_create` из `docs/Prompt/AgentTaskCreate.md` (это runtime-вход промпта для таблицы `prompts`, а не документация).

### Фронтенд (`apps/web/src/`)
- `entities/assistant-run/model/store.ts`, `entities/audit/model/store.ts` и `entities/billing/model/store.ts` — эталонные примеры Zustand `persist` с `createJSONStorage(() => localStorage)` и `partialize` (`ai-assistant:agent-runs:v1`, `ai-assistant:audit-history:v1`, `ai-assistant:billing:v1`). Особенно `useBillingStore` — точный образец для `useReminderStore` (обновление только при явном открытии раздела, без авто-опроса).
- `entities/task/model/store.ts`, `model/types.ts`, `api/tasks-api.ts`, `ui/task-item.tsx` — текущий in-memory стор задач, типы, HTTP-клиент (сейчас молча отбрасывает `reminder` и `reminderTime`), рендер элемента задачи (уже имеет заготовку бейджа напоминания для неактуальных полей).
- `entities/project/model/store.ts` — текущий in-memory стор проектов.
- `views/tasks/ui/tasks-page.tsx` — безусловно вызывает `fetchProjects()` и `fetchTasks()` при каждом монтировании; содержит `SegmentedTabs` с тремя вкладками (`Сегодня | Завтра | Просрочено`) — состав вкладок здесь **не менять**.
- `views/projects/ui/projects-page.tsx` — безусловно вызывает `fetchProjects()` при каждом монтировании.
- `views/project-detail/ui/project-detail-page.tsx` — получает `detail.tasks` и передаёт их в `mergeProjectTasks`.
- `features/task-form/ui/task-form.tsx` — форма создания и редактирования задачи с уже свёрстанным блоком «Доп. настройки · напоминания» (сейчас значения не гидрируются при редактировании и не уходят в API).
- `features/pending-action-review/ui/pending-action-card.tsx` и `pending-action-edit-sheet.tsx` — карточка и шторка редактирования черновика `pending_action`.
- `entities/pending-action/model/types.ts` — клиентское зеркало `TaskCreatePayload`, `PatchPendingActionInput`, `ConfirmPendingActionResponse`.
- `views/settings/ui/settings-notifications-page.tsx` (маршрут `app/settings/notifications/page.tsx`) — текущий экран «Уведомления и расписания» с карточкой «Напоминание о сроке задачи» (`reminderRule`), которую нужно убрать и заменить подвкладкой/управлением активными напоминаниями.
- `entities/settings/model/types.ts` и `model/store.ts` — `ReminderRule`, `REMINDER_RULE_LABELS`, `reminderRule` в `UserSettings` / `useSettingsStore`.
- `shared/ui/segmented-tabs.tsx`, `shared/ui/sheet.tsx`, `shared/ui/card.tsx`, `shared/ui/chip.tsx`, `shared/ui/empty-state.tsx`, `shared/ui/info-note.tsx` — готовые UI-примитивы для переиспользования.

---

## 2. Утверждённые решения и инварианты

1. **Кэш без пингов между сторами и без привязки к `assistant_runs`:** задачи и проекты меняются не только через агента. Оба стора (`useTaskStore` и `useProjectStore`) переводятся на `persist` в `localStorage` и проверяют актуальность по лёгкой серверной метке, зависящей от обеих таблиц (`tasks` и `projects`), так как архивация проекта скрывает задачи без изменения `tasks.updated_at`, а список проектов содержит счётчики активных задач.
2. **`reminders` — единственный источник правды для напоминаний:** в таблицу `tasks` не добавляются дублирующие колонки `reminder_rule` / `reminder_time`. Каждое напоминание всегда жёстко привязано к задаче (`reminders.task_id → tasks.id`, `ON DELETE CASCADE`). Одна задача может иметь несколько напоминаний.
3. **Раздельный домен, одно подтверждение при создании через агента:** на уровне БД, репозитория и HTTP API напоминания отделены от задач. Но для сценария «новая задача + напоминание в одном запросе» сохраняется инвариант `1 assistant_run → 1 pending_action` (`findByRunId`): черновик напоминания хранится в `pending_actions.payload`. Пока действие не подтверждено, в `reminders` ничего не пишется. Запись в `tasks` и `reminders` выполняется атомарно в одной транзакции при `confirm()`.
4. **Сохраняем `kind` и строгий `remind_at` (`timestamptz`):** в `remind_at` не пишется сырой текст. Приблизительное время отмечается булевым флагом `is_approximate`, а `kind` нужен, чтобы при переносе `dueDate` автоматически пересчитывать только `DAY_BEFORE` / `ON_DUE_DATE`, не затрагивая ручные `CUSTOM` и системные `OVERDUE_3_DAYS`.
5. **Дефолтное время:** для `DAY_BEFORE` и `ON_DUE_DATE` без явно заданного времени используется `09:00` в часовом поясе `Europe/Moscow`.
6. **Защита от прошлого и правило для `dueDate === сегодня`:** напоминания с `remindAt <= now` никогда не создаются. Если `dueDate` выпадает на сегодняшний день (в `Europe/Moscow`) и выбрано `DAY_BEFORE` (вчера уже в прошлом), выполняется fallback — **за 2 часа до времени задачи** (`dueDate + dueTime - 2 часа`), но только если `dueTime` задан и полученное время строго больше `now`. Если `dueTime` не указан или `dueDateTime - 2 ч <= now` — напоминание не создаётся.
7. **Дефолт агента при отсутствии упоминания:** если пользователь в речи не просил о напоминании, в черновик пишется `null`, и запись в `reminders` при подтверждении не создаётся.
8. **Точки управления в UI:** `/tasks` остаётся с тремя вкладками (`Сегодня | Завтра | Просрочено`). Управление всеми активными напоминаниями (просмотр, редактирование, отмена, переход к связанной задаче) выносится в `/settings/notifications`, откуда **удаляется** устаревшая глобальная настройка «Напоминание о сроке задачи» (`reminderRule`). Изменение напоминания конкретной задачи по-прежнему доступно и внутри самой задачи (`/tasks/[id]`), через те же API-ручки.
9. **Правила списка напоминаний в `/settings/notifications`:**
   - задачи из архивных проектов (и с архивным родительским проектом) **исключаются всегда** (в т.ч. без лишнего переключателя показа архива в UI);
   - клиентский стор `useReminderStore` работает по паттерну `useBillingStore` (`persist` в `localStorage`, обновление **только при заходе на вкладку** `Напоминания`, без автообновления, без `visibilitychange` и без пользовательских контролов сортировки);
   - ввод `CUSTOM`-напоминания выполняется через поля **даты + времени** с клиентской и серверной валидацией (корректный формат, момент строго в будущем `> now`).
10. **Утренняя сводка в БД (`user_settings`):** отдельную колонку в таблицу `users` **не добавляем**, так как `user_settings` уже содержит `daily_summary_time` и `daily_summary_enabled` с привязкой `user_id → users.id`. Подключаем существующий блок «Утренняя сводка» в `/settings/notifications` к этой таблице через API, чтобы будущий крон читал актуальные настройки из БД.

---

## 3. Неопределённости и согласования перед стартом

1. **Расхождение значения по умолчанию для `daily_summary_time`:** в схеме БД (`users.ts`) задано `08:00:00`, а на фронте (`entities/settings/model/store.ts`) — `08:30` (и подсказка в UI «По умолчанию — 08:30 по Москве»). В рамках реализации использовать значение из БД как источник правды (`08:00`), либо отдельно подтвердить смену дефолта в схеме на `08:30`.

---

## 4. Организация кода и правила комментариев

- **FSD и границы слоёв:**
  - `entities/*` — только доменные типы, API-клиенты/репозитории, сторы и базовые UI-представления одной сущности.
  - `features/*` — пользовательские сценарии и оркестрация (`task-form`, `pending-action-review`, `command-run`).
  - `views/*` — композиция страниц (`tasks-page`, `projects-page`, `settings-notifications-page`).
  - На бэкенде: `entities/reminder` — единственное место SQL-операций над таблицей `reminders`; роуты и `pendingActionsRepository` не пишут в `reminders` напрямую в обход репозитория.
- **Типы и конфигурация:**
  - Все типы, интерфейсы и union-значения размещать в `model/types.ts` соответствующих слайсов (не объявлять рядом с компонентами или бизнес-логикой).
  - Константы и конфигурацию (ключи `localStorage`, `SYNC_TTL_MS`, дефолтное время `09:00`, `Europe/Moscow`, сдвиг fallback `-2 часа`, лимиты, подписи enum-ов) выносить в `model/config.ts` или принятые в проекте места рядом с типами (`TASK_REMINDER_LABELS` / аналоги), отдельно от функций обработки и UI.
- **Комментарии:** добавлять только для важных и неочевидных решений (например, почему `projects.updated_at` входит в `etag` задач, почему `CUSTOM`-напоминания не пересчитываются при переносе `dueDate`, почему fallback `DAY_BEFORE → -2 ч` ограничен `> now`, почему `pending_actions` не пишет в `reminders` до `confirm()`). Не комментировать очевидные действия и не дублировать код комментариями.
- **Без задач по документации:** в рамках реализации не создавать и не обновлять README, технические заметки и прочие документы. Правка `docs/Prompt/AgentTaskCreate.md` — исключение, так как этот файл является runtime-источником системного промпта для `seed.ts`.

---

## 5. Потоки данных и поведения (Flow)

### 5.1. Кэш задач и проектов (`localStorage` + лёгкая метка `meta`)

**Бэкенд:**
1. Добавить общий read-only хелпер получения метки актуальности рабочего пространства (переиспользуется обоими маршрутами). В одном лёгком агрегирующем запросе без join-ов и сортировок возвращаются:
   - максимальный `updated_at` среди активных `tasks` (`is_active = true`);
   - количество активных `tasks` (ловит удаления и soft-delete);
   - максимальный `updated_at` среди `projects` (ловит архивацию, переименование и смену приоритета проектов);
   - количество `projects` (ловит добавления/удаления проектов);
   - детерминированный `etag`, собранный из этих четырёх значений.
2. Зарегистрировать `GET /api/tasks/meta` в `tasks.routes.ts` (строго до `/api/tasks/:id`) и `GET /api/projects/meta` в `projects.routes.ts` (строго до `/api/projects/:id`). Оба возвращают ту же структуру метки.
3. Необязательное усиление без усложнения: проверка `If-None-Match` на `GET /api/tasks` и `GET /api/projects` с ответом `304 Not Modified` при совпадении `etag`.

**Фронтенд (`useTaskStore` и `useProjectStore`):**
1. Обернуть оба стора в `persist` с `createJSONStorage(() => localStorage)` (ключи по принятому стилю: `ai-assistant:tasks:v1` и `ai-assistant:projects:v1`).
2. Через `partialize` сохранять только:
   - в `useTaskStore`: `tasks` и `syncMeta` (`etag`, `checkedAt`);
   - в `useProjectStore`: `projects` и `syncMeta` (`etag`, `checkedAt`).
   Временные флаги (`loading`, `error`) не персистить.
3. Добавить методы `syncTasks(options)` и `syncProjects(options)`:
   - Вход: необязательный флаг `force`.
   - Если данные уже есть (после гидрации из `localStorage` или загрузки), `force` не задан, и с `syncMeta.checkedAt` прошло меньше `SYNC_TTL_MS` (вынести в `config.ts`, ориентир 20–30 секунд) — завершить без сетевых запросов.
   - Иначе выполнить лёгкий запрос `/api/tasks/meta` или `/api/projects/meta`.
   - Если полученный `etag` совпадает с `syncMeta.etag` — обновить только `checkedAt` и ничего не перезаписывать.
   - Если `etag` отличается или кэш пустой — выполнить существующий `fetchTasksApi()` / `fetchProjectsApi(true)`, обновить список в сторе и записать новые `etag` и `checkedAt`.
4. Точки вызова:
   - `views/tasks/ui/tasks-page.tsx` при монтировании вызывает `syncProjects()` и `syncTasks()`. Если кэш не пуст, интерфейс рисуется мгновенно без блокирующего спиннера.
   - `views/projects/ui/projects-page.tsx` при монтировании вызывает `syncProjects()`.
   - На возврат во вкладку / Telegram Mini App (`visibilitychange`, когда документ становится `visible`) вызывать `syncTasks({ force: true })` и `syncProjects({ force: true })`.
   - `views/project-detail/ui/project-detail-page.tsx` сохраняет текущую схему: при открытии проекта получает `detail.tasks` и мержит их в `useTaskStore` через `mergeProjectTasks`.
5. Поведение после локальных мутаций (без межсторовых пингов):
   - `createTask`, `updateTask`, `setTaskStatus`, `toggleTask`, `createProject`, `updateProject`, `setArchived` кладут полученный от API объект прямо в свой стор и сбрасывают `syncMeta.checkedAt` в `0` (не вызывая немедленный refetch).
   - После успешного `POST /api/pending-actions/:id/confirm` на фронте, если в ответе есть `createdEntity`, добавить его в `useTaskStore` через upsert-логику и сбросить `syncMeta.checkedAt` в `0` (аналогично сбросить `checkedAt` у `useProjectStore`, чтобы при следующем визите на `/projects` обновились счётчики активных задач).
   - При будущей поддержке нескольких аккаунтов ключи `localStorage` должны быть изолированы по пользователю или сбрасываться при смене аккаунта.

---

### 5.2. База данных и домен `entities/reminder`

**Схема БД и миграция `0008`:**
1. В `apps/api/src/shared/db/schema/projects.ts`:
   - Расширить `reminderKindEnum` до набора `DAY_BEFORE`, `ON_DUE_DATE`, `CUSTOM`, `OVERDUE_3_DAYS` (в SQL-миграции безопасно перевести существующие значения `'DUE'`, если они есть, в `'ON_DUE_DATE'`).
   - Добавить в `reminders` колонку `is_approximate` (`boolean`, `NOT NULL`, default `false`).
   - Таблицу `tasks` не изменять. Существующие индексы `reminders_status_date_idx` и `reminders_task_idx` сохранить.
2. Зарегистрировать новую миграцию в `drizzle/meta/_journal.json` под индексом `0008`.

**Доменный модуль `apps/api/src/entities/reminder/`:**
- `model/types.ts` — типы `ReminderKind`, `ReminderStatus`, `TaskReminderRuleInput` (`NONE | DAY_BEFORE | ON_DUE_DATE | CUSTOM`), `ReminderDraft` (компактный объект черновика: `kind`, `remindAt`, `remindTime`, `isApproximate`), `ReminderRecord`, `ReminderWithTaskRecord` (для списка в `/settings/notifications`: само напоминание + метаданные связанной задачи и проекта/подпроекта), входы создания и обновления.
- `model/config.ts` — дефолтное время (`09:00`), дефолтная таймзона (`Europe/Moscow`), величина fallback-сдвига для сегодняшних задач (`2` часа).
- `lib/compute-remind-at.ts` — чистая функция расчёта момента напоминания:
  - Вход: `draft`, `dueDate`, `dueTime`, `now`, `timezone`, `defaultTime`.
  - Если `draft` отсутствует или `kind === "NONE"` → возвращает `null`.
  - Если `kind === "DAY_BEFORE"`: без `dueDate` возвращает `null`. Если `dueDate` — сегодня (в `timezone`) или `dueDate - 1 день` уже не в будущем, вычисляет `dueDate + dueTime - 2 часа` (только при наличии `dueTime`); если `dueTime` отсутствует — возвращает `null`. Если `dueDate` завтра или позже — берёт `dueDate - 1 день` и время `draft.remindTime ?? defaultTime` в `timezone`; `isApproximate = true`, если `draft.isApproximate` или время не было задано явно.
  - Если `kind === "ON_DUE_DATE"`: без `dueDate` возвращает `null`. Берёт `dueDate` и время `draft.remindTime ?? dueTime ?? defaultTime` в `timezone`; `isApproximate = true`, если `draft.isApproximate` или не заданы ни `remindTime`, ни `dueTime`.
  - Если `kind === "CUSTOM"`: приоритет у валидного `draft.remindAt` (ISO с оффсетом или UTC, поддерживает произвольную дату и сдвиги вроде «через 2 часа»). Если `remindAt` нет, но есть `dueDate` и `draft.remindTime`, собирает момент в `timezone`. Иначе возвращает `null`.
  - Финальная защита от прошлого: если полученный момент `<= now`, возвращает `null` (плюс можно вернуть причину пропуска для отображения подсказки в UI, не создавая строку в БД).
- `api/reminders.repository.ts` — все пишущие методы принимают `DbExecutor` для участия в транзакциях:
  - `findById`, `listByTaskId`, `listPendingByTaskIds` (батчевая выборка по массиву `taskIds` без N+1);
  - `listWithTaskDetails` (join с `tasks`, `projects` и родительским проектом через `alias`, сортировка по `remind_at ASC` — для экрана `/settings/notifications`);
  - `create`, `update` (обновление разрешено только для `PENDING`, иначе `409`), `cancelById` (идемпотентно переводит `PENDING → CANCELLED`);
  - `cancelPendingByTaskId` (с необязательным фильтром по `kinds`);
  - `applyDraftForNewTask` (общий хелпер: вызывает `compute-remind-at` и при непустом результате вставляет строку в `reminders`);
  - `syncAutoRemindersForTask` (при переносе `dueDate`/`dueTime` находит `PENDING`-напоминания с `kind IN ('DAY_BEFORE', 'ON_DUE_DATE')`, переводит устаревшие в `CANCELLED` и при валидном новом `remindAt` создаёт обновлённые; **`CUSTOM` и `OVERDUE_3_DAYS` не трогает**).

---

### 5.3. HTTP API напоминаний и связь с роутами задач

Создать `apps/api/src/app/routes/reminders.routes.ts` и зарегистрировать в `apps/api/src/app/app.ts`:
- `GET /api/reminders` — фильтры `taskId`, `status` (по умолчанию при отсутствии `taskId` возвращает `PENDING`). Всегда **исключает** напоминания задач, относящихся к архивным проектам или проектам с архивным родителем (проверяются `projects.is_active`, `projects.archived_at`, а также родительский проект через `alias`, по аналогии с `tasksRepository.list`), и неактивные задачи (`tasks.is_active = false`). Возвращает напоминания, отсортированные по `remind_at ASC`, обогащённые названием/сроком/статусом связанной задачи и именем проекта/подпроекта.
- `POST /api/tasks/:taskId/reminders` — проверяет UUID, существование и активность задачи (`IN_PROGRESS`, не архивна), рассчитывает `remindAt` (при переданном `draft` или явном `remindAt`), запрещает создание в прошлом (`400`), создаёт запись в `reminders`.
- `PATCH /api/reminders/:id` — редактирует `PENDING`-напоминание (`kind`, `remindAt`, `remindTime`, `isApproximate`). Пересчитывает `remindAt` при необходимости, проверяет `> now`, для `SENT` / `CANCELLED` возвращает `409`.
- `POST /api/reminders/:id/cancel` — переводит `PENDING → CANCELLED` (идемпотентно, если уже `CANCELLED`; `409` если `SENT`).

**Синхронизация утренней сводки с `user_settings`:**
- Создать минимальный репозиторий `apps/api/src/entities/user-settings/` (`model/types.ts`, `api/user-settings.repository.ts`), который определяет основного активного пользователя тем же запросом, что и `billingRepository.getPrimaryUserBalance()` (`users.is_active = true`, `createdAt ASC, id ASC`, `limit(1)`), и умеет:
  - читать строку `user_settings` (при отсутствии строки — создавать запись по умолчанию с `timezone = 'Europe/Moscow'`, либо возвращать дефолты и делать upsert при первом `PATCH`);
  - обновлять `dailySummaryEnabled`, `dailySummaryTime` (нормализовать через существующие `parseValidTime` / `normalizeDbTime`) и при необходимости `timezone`.
- Добавить эндпоинты (в `settings.routes.ts` или отдельном `user-settings.routes.ts`, зарегистрировать в `app.ts`):
  - `GET /api/user/settings` — возвращает `{ dailySummaryEnabled, dailySummaryTime, timezone, notificationsEnabled }` (время в формате `HH:mm`).
  - `PATCH /api/user/settings` — валидирует Zod-схемой (boolean + `parseValidTime`), сохраняет в `user_settings` и возвращает обновлённое состояние.
- Таблицу `users` не изменять (новая колонка не нужна).

**Обновление существующих роутов задач и проектов:**
- `GET /api/tasks`, `GET /api/tasks/:id` и `GET /api/projects/:id` (`detail.tasks`) — после выборки задач одним батчевым вызовом `remindersRepository.listPendingByTaskIds` прикрепляют к каждой задаче массив активных `PENDING`-напоминаний (`reminders`, отсортированный по `remindAt ASC`).
- `POST /api/tasks` — принимает необязательное поле `reminder` (формата `ReminderDraft`). В одной транзакции создаёт задачу через `tasksRepository.create` и вызывает `remindersRepository.applyDraftForNewTask`. Возвращает задачу вместе с массивом `reminders`.
- `PATCH /api/tasks/:id` — в одной транзакции обновляет задачу; если изменились `dueDate` или `dueTime`, вызывает `remindersRepository.syncAutoRemindersForTask`. Редактирование самих напоминаний у существующей задачи идёт через `/api/tasks/:taskId/reminders`, `/api/reminders/:id` и `/api/reminders/:id/cancel`.
- `POST /api/tasks/:id/status` — в одной транзакции обновляет статус; при переходе в `COMPLETED` или `CANCELLED` вызывает `remindersRepository.cancelPendingByTaskId`. При возврате в `IN_PROGRESS` ранее отменённые напоминания автоматически не восстанавливаются.

---

### 5.4. Агент (`task.create`), `pending_actions` и подтверждение

1. **Промпт `docs/Prompt/AgentTaskCreate.md` (runtime-вход для `seed.ts` → `agent_task_create`):**
   - Добавить правило извлечения необязательного поля `reminder` (объект с `kind` в нижнем регистре `none | day_before | on_due_date | custom`, `remindAt`, `remindTime`, `isApproximate`) или `null`.
   - Если пользователь не упоминал напоминание — строго `null`.
   - Если явно просил *«без напоминания / не напоминать»* — `null` или `none`.
   - Если явно просил *«напомни…»* (включая *«напомни через 2 часа»*, *«напомни в 13:00»*, *«напомни завтра»*) — заполнить `reminder`, не теряя эту часть при очистке `title`.
   - Для лекарств и добавок сохранить существующий предохранитель: не выдумывать и не менять время/кратность/дозировки сверх того, что явно назвал пользователь.
   - После правки файла прогнать `seed.ts` (авто-версионирование обновит промпт в БД).
2. **LLM-схема и типы `command-run`:**
   - В `apps/api/src/features/assistant/command-run/model/schemas.ts` добавить опциональный `reminder` в `taskCreateLlmOutputSchema` (с нормализацией регистра для `kind`).
   - В `apps/api/src/features/assistant/command-run/model/types.ts` расширить `TaskCreateLlmOutput`.
3. **Валидация черновика (`validate-draft.ts`):**
   - В `validateTaskDraft` нормализовать `reminder`: проверить формат ISO `remindAt` и `HH:mm` `remindTime` (опираться на существующий `parseValidTime`), при `NONE` или отсутствии валидных данных приводить к `null`, не требовать уточнений (`NEEDS_CLARIFICATION`) из-за отсутствия напоминания.
   - В `revalidateManualTaskDraft` поддержать ручную правку поля `reminder` в карточке черновика.
4. **`pending_actions` (черновик и атомарное подтверждение):**
   - Расширить `TaskCreatePayload` (на бэке и на фронте) необязательным полем `reminder: ReminderDraft | null`.
   - Расширить `patchPendingActionSchema` в `pending-actions.routes.ts` полем `reminder`.
   - В `asTaskCreatePayload` в `pending-actions.repository.ts` обеспечить обратную совместимость: старые записи без `reminder` трактуются как `null`.
   - Пока `pending_action` находится в `PENDING` или `NEEDS_CLARIFICATION`, в таблицу `reminders` **ничего не записывается**.
   - В `pendingActionsRepository.confirm()` внутри существующей транзакции `getDb().transaction(...)`:
     1. создать задачу через `tasksRepository.create(tx, ...)`;
     2. если `payload.reminder` присутствует и `kind !== "NONE"`, вызвать `remindersRepository.applyDraftForNewTask(tx, ...)`;
     3. перевести `pending_action` в `APPLIED` с `result_entity_id = createdTask.id`;
     4. вернуть созданную задачу, обогащённую массивом `reminders`.
   - При повторном (идемпотентном) вызове `confirm()` (`locked.status === "APPLIED"`) напоминание повторно не создаётся; к возвращаемой задаче подтягиваются её текущие напоминания.

---

### 5.5. Фронтенд: формы, карточка подтверждения и `/settings/notifications`

1. **Новый слайс `apps/web/src/entities/reminder/`:**
   - `model/types.ts` — `ReminderKind`, `ReminderStatus`, `TaskReminderRuleInput`, `ReminderDraft`, `Reminder`, `ReminderWithTask`.
   - `model/config.ts` — ключ `localStorage` (`ai-assistant:reminders:v1`), подписи видов напоминаний (`DAY_BEFORE`, `ON_DUE_DATE`, `CUSTOM`, `NONE`), дефолтные значения и вспомогательные форматы отображения даты/времени.
   - `api/reminders-api.ts` — функции для `GET /api/reminders`, `POST /api/tasks/:taskId/reminders`, `PATCH /api/reminders/:id`, `POST /api/reminders/:id/cancel` (через общий `apiRequest`).
   - `model/store.ts` — `useReminderStore` с `persist` по точному образцу `useBillingStore`:
     - через `partialize` сохраняет `reminders` и `lastSyncedAt` (без флагов загрузки/ошибки);
     - метод `syncReminders()` запрашивает `GET /api/reminders?status=PENDING`, заменяет список и обновляет `lastSyncedAt`; вызывается **только при открытии подвкладки `Напоминания`** в `/settings/notifications` (без автообновления, без `visibilitychange` и без таймеров);
     - методы `updateReminder` / `cancelReminder` вызывают API и сразу обновляют/убирают элемент в локальном сторе (плюс обновляют соответствующую задачу в `useTaskStore` или сбрасывают ей `syncMeta.checkedAt`).
2. **Обновление `entities/task/`:**
   - В `model/types.ts` добавить массив `reminders?: Reminder[]` в `Task` и `reminder?: ReminderDraft | null` в `TaskInput` (при создании); убрать устаревшие неиспользуемые поля `reminder` / `reminderTime` или аккуратно заменить их на `reminders`.
   - В `api/tasks-api.ts` добавить `fetchTasksMetaApi()`, в `createTaskApi` передавать `reminder` (если задан и не `NONE`).
   - В `ui/task-item.tsx` перевести отображение бейджа напоминания на реальное ближайшее напоминание из `task.reminders`.
3. **Форма задачи (`features/task-form/ui/task-form.tsx`):**
   - При `mode === "edit"` гидрировать состояние напоминания из `existingTask.reminders?.[0]` (сейчас этот блок не гидрируется).
   - Для `CUSTOM` использовать ввод **даты + времени** (поддержка произвольной даты, отличной от `dueDate`, и сценария «через 2 часа») с лёгкой валидацией после ввода пользователя: заполнены оба поля, корректный формат, момент строго в будущем (`> now`).
   - Поддержать отображение подсказки для правила `dueDate === сегодня` + `DAY_BEFORE` (если `dueTime` есть — будет создано за 2 часа до срока, если нет или время в прошлом — напоминание не создаётся).
   - При `mode === "create"` отправлять `reminder` внутри `POST /api/tasks`.
   - При `mode === "edit"` сохранять правки полей задачи через `PATCH /api/tasks/:id`, а изменение/добавление/отмену напоминания — через отдельные вызовы `entities/reminder/api/reminders-api.ts`, после чего обновлять `reminders` у задачи в `useTaskStore`.
4. **Подтверждение действий агента (`features/pending-action-review/`):**
   - В `pending-action-card.tsx` отображать строку/чип напоминания, если `payload.reminder` задан и не `NONE` (включая признак приблизительности).
   - В `pending-action-edit-sheet.tsx` добавить выбор/правку напоминания с полями **даты + времени** для `CUSTOM` и базовой валидацией (`PATCH /api/pending-actions/:id`).
   - В месте вызова `confirm` обновить `useTaskStore` полученным `createdEntity` (включая `reminders`) и сбросить `syncMeta.checkedAt` у `useTaskStore` и `useProjectStore`.
5. **Экран `/settings/notifications` (`views/settings/ui/settings-notifications-page.tsx`):**
   - **Удалить** карточку «Напоминание о сроке задачи» (`Select` с `reminderRule`), а также вычистить неиспользуемый `reminderRule` / `ReminderRule` / `REMINDER_RULE_LABELS` из `entities/settings/model/types.ts` и `model/store.ts` (проверив отсутствие других потребителей).
   - Подключить карточку **«Утренняя сводка»** (`morningSummaryEnabled`, `morningSummaryTime`) к `GET /api/user/settings` и `PATCH /api/user/settings`:
     - при открытии `/settings/notifications` подгрузить актуальные настройки из БД (через `entities/settings/api/user-settings-api.ts`);
     - при переключении тумблера или изменении времени (с простой валидацией `HH:mm`) отправлять `PATCH /api/user/settings` и обновлять `useSettingsStore` (при ошибке сохранять предыдущее значение и показать понятную ошибку).
   - Добавить переиспользуемый `SegmentedTabs` с двумя подвкладками: **`Настройки`** (утренняя сводка, контроль просрочки, инфо-заметка) и **`Напоминания`** (текущие активные `PENDING`-напоминания).
   - На подвкладке **`Напоминания`**:
     - при переходе на подвкладку вызывать `useReminderStore.syncReminders()` (пока идёт запрос — сразу показывать данные из `localStorage`, если они есть);
     - показывать простой список в `CardList` **без контролов сортировки** (порядок задаёт API по `remind_at ASC`): название связанной задачи (ссылка на `/tasks/[taskId]`, подчёркивающая, что напоминание всегда привязано к задаче), проект/подпроект, отформатированные дату и время `remindAt`, чип типа (`kind`) и пометку «приблизительно» при `isApproximate`;
     - предусмотреть действия **«Изменить»** (открывает переиспользуемый `Sheet` редактирования с полями **даты + времени** и лёгкой валидацией `> now`, сохраняет через `useReminderStore.updateReminder`) и **«Отменить»** (`useReminderStore.cancelReminder`);
     - при пустом списке показывать `EmptyState` с пояснением, что напоминания создаются в задачах или через агента.
   - На странице `/tasks` (`views/tasks/ui/tasks-page.tsx`) вкладки остаются прежними: `Сегодня | Завтра | Просрочено`.

---

## 6. Поэтапный порядок реализации

1. **Этап 1 — Кэш задач и проектов:** общий хелпер метки актуальности на бэке, `GET /api/tasks/meta`, `GET /api/projects/meta`, перевод `useTaskStore` и `useProjectStore` на `persist` + `syncTasks()` / `syncProjects()`, подключение в `tasks-page.tsx`, `projects-page.tsx` и `visibilitychange`.
2. **Этап 2 — БД, домены `reminders` и `user-settings`, API:** миграция `0008`, модуль `entities/reminder` (`types`, `config`, `compute-remind-at`, `reminders.repository`), `reminders.routes.ts` (с безусловным исключением архивных проектов), обогащение выдачи задач и проектов, транзакционный `POST /api/tasks`, пересчёт при `PATCH /api/tasks/:id`, отмена `PENDING` при `COMPLETED`/`CANCELLED`; плюс `entities/user-settings` и ручки `GET/PATCH /api/user/settings`.
3. **Этап 3 — Агент и `pending_actions`:** обновление `docs/Prompt/AgentTaskCreate.md` + прогон `seed.ts`, расширение схем/валидатора `command-run`, `TaskCreatePayload`, `patchPendingActionSchema`, `asTaskCreatePayload` и атомарной транзакции `confirm()`.
4. **Этап 4 — Фронтенд:** слайс `entities/reminder` (включая `useReminderStore` с `persist` по образцу `useBillingStore`), правка `tasks-api.ts`, `task-item.tsx`, `task-form.tsx` (ввод даты+времени и валидация для `CUSTOM`), `pending-action-card.tsx`, `pending-action-edit-sheet.tsx`, обновление `useTaskStore` после `confirm`, переработка `/settings/notifications` (удаление `reminderRule`, подключение утренней сводки к `/api/user/settings`, подвкладка `Напоминания` без сортировок, с обновлением только при входе на вкладку, изменением в `Sheet`, отменой и ссылкой на задачу).

---

## 7. Минимальное тестирование (в конце реализации)

Проверить только ключевые сценарии и важные граничные случаи, без раздувания тестовой инфраструктуры:

- **Метка синхронизации (`meta`):** `etag` меняется при создании/редактировании/soft-delete задачи, при архивации проекта и при изменении числа проектов.
- **Расчёт времени (`compute-remind-at`):**
  - `DAY_BEFORE` и `ON_DUE_DATE` без явного времени дают `09:00` в `Europe/Moscow` и `isApproximate = true`;
  - `dueDate === сегодня` + `DAY_BEFORE` с `dueTime` в будущем (более чем через 2 часа) даёт `dueDateTime - 2 часа`; без `dueTime` или если результат `<= now` — возвращает `null`;
  - `CUSTOM` с явным `remindAt` сохраняет переданный момент; `remindAt <= now` возвращает `null`;
  - `null` / `NONE` возвращает `null`.
- **Транзакционный `confirm()` и жизненный цикл напоминаний:**
  - `pending_action` с `reminder != null` создаёт пару `task + reminder` в одной транзакции;
  - `reminder = null` не создаёт строку в `reminders`;
  - старый `pending_action` без поля `reminder` успешно подтверждается;
  - повторный `confirm()` идемпотентен и не создаёт дубль напоминания;
  - перевод задачи в `COMPLETED` / `CANCELLED` отменяет её `PENDING`-напоминания;
  - перенос `dueDate` задачи пересчитывает `DAY_BEFORE` / `ON_DUE_DATE` и не трогает `CUSTOM`;
  - `GET /api/reminders` не возвращает напоминания задач из архивных проектов (включая дочерние подпроекты);
  - `GET/PATCH /api/user/settings` сохраняет и возвращает `dailySummaryEnabled` и `dailySummaryTime` (и отклоняет некорректный формат времени).
- **Ручная проверка UI и сборки:**
  - сборка и typecheck `apps/api` и `apps/web`;
  - в Network: повторное открытие `/tasks` и `/projects` внутри TTL — без запросов, после TTL без изменений — только `meta`;
  - сквозной прогон: создать задачу с напоминанием вручную, создать через агента с фразой «напомни…», проверить карточку `pending_action`, подтвердить, проверить строки в `tasks` и `reminders`, отредактировать и отменить напоминание сначала из `/settings/notifications` (проверить, что `GET /api/reminders` уходит только при открытии подвкладки), затем из `/tasks/[id]`, убедиться что изменения синхронизированы и сохраняются после reload;
  - изменить время/тумблер «Утренняя сводка» в `/settings/notifications`, перезагрузить страницу и убедиться, что значения подтянулись из `user_settings`.
