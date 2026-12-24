# FrontendRefactorV1

Рефакторинг навигации, экрана диктовки и асинхронной обработки голосового/текстового ввода на ветке `FrontentRefactorV1`.

## Цель и границы

- **Убрать блокировку пользователя на экране диктовки:** раньше `/voice` скрывал `BottomNav` (`isFocusedRoute`), а ожидание ответа держалось в локальном `useState` — при уходе или перезагрузке терялось и ожидание, и результат.
- **Убрать дублирование на старой Главной (`/`):** `TodayTasksSection` дублировал «Сводку», а `TopProjectsSection` — «Проекты».
- **Вынести диктовку и обработку в центральную вкладку «Агент» (`/agent`)**, чтобы пользователь мог надиктовать голос или отправить текст, сразу уйти читать другие разделы и вернуться к готовому результату (включая полную перезагрузку страницы).
- **Переименовать «Сводку» (`/summary`) в «Задачи» (`/tasks`)**, оставив динамическую группировку (`Сегодня` / `Завтра` / `Просрочено`).
- **Не входит в этот этап:** бэкенд/БД для задач и проектов, крон переноса просрочек, вкладка «Отложенные», лента сообщений/вопросов агента и подтверждение черновиков задач.

---

## Изменения архитектуры и логики

### 1. Бэкенд (`apps/api`) — асинхронный запуск `202 Accepted`

Раньше `POST /api/voice/transcriptions` и `POST /api/assistant/text-inputs` синхронно ждали окончания всего пайплайна (`STT → LLM validation → saving`) и только потом отвечали. Если пользователь обновлял страницу или закрывал вкладку, клиент терял связь с обработкой.

- **Оркестратор запуска** (`apps/api/src/features/assistant/assistant-run/index.ts`):
  - логика выполнения пайплайна вынесена во внутреннюю функцию `executeAssistantRun(assistantId, runId, input)`;
  - `runAssistantRun(input)` сохранён без изменения контракта (совместим с существующими тестами);
  - добавлен `enqueueAssistantRun(input): Promise<AssistantRunHistoryItem>` — создаёт строку со статусом `PROCESSING` в `assistant_runs`, запускает `executeAssistantRun` в фоне (`.catch` страхует от unhandled rejection, ошибки штатно пишутся через `safeFailRun`) и сразу возвращает созданную запись.
- **Репозиторий и история**:
  - `createProcessingRunRecordOrThrow` (`apps/api/src/features/assistant/assistant-run/model/process-run.ts`) — возвращает полную строку созданного `PROCESSING`-запуска;
  - `enqueueVoiceInput` и `enqueueTextInput` (`apps/api/src/features/assistant/voice-input/index.ts`) — валидация аудио и текста остаётся **синхронной** (`400` отдаётся сразу), в фон уходит только сам пайплайн;
  - `assistantRunsRepository.getHistoryById(assistantId, id)` (`apps/api/src/entities/assistant-run/api/assistant-runs.repository.ts`) и `getRunHistoryById(id)` (`apps/api/src/features/assistant/voice-input/model/transcript-history.ts`) — чтение запуска по `id` независимо от статуса.
- **HTTP-роуты**:
  - `POST /api/voice/transcriptions` (`apps/api/src/app/routes/voice.routes.ts`) → **`202 Accepted`** с `AssistantRunHistoryItem`;
  - `POST /api/assistant/text-inputs` (`apps/api/src/app/routes/text.routes.ts`) → **`202 Accepted`** с `AssistantRunHistoryItem`;
  - `GET /api/assistant/runs/:id` (`apps/api/src/app/routes/runs.routes.ts`) → возвращает любой статус (`PROCESSING` / `DONE` / `FAILED`), а не только `DONE`. `GET /api/assistant/runs` не менялся.

### 2. Фронтенд (`apps/web`) — глобальный стор и `localStorage`

Чтобы результаты и активная обработка не зависели от монтирования конкретной страницы и не создавали лишних запросов к БД при переключении вкладок:

- **Типы и стор** (`apps/web/src/entities/assistant-run/model/{types,store}.ts`):
  - `useAssistantRunStore` с Zustand `persist` → `localStorage` (ключ `ai-assistant:agent-runs:v1`, версия `1`);
  - персистятся **только** `runs` (текущие активные/нескрытые запуски экрана `/agent`, без всей истории из БД) и `hasUnread`;
  - **ноль запросов в БД** при переключении вкладок и повторном открытии `/agent`, когда нет `PROCESSING`-запусков;
  - `pollProcessingRuns()` — запрашивает `GET /api/assistant/runs/:id` каждые **2 сек**, **только пока** среди `runs` есть хотя бы один запуск со статусом `PROCESSING`, и останавливается после `DONE` / `FAILED`;
  - `syncActiveOnBoot()` — один разовый запрос при полной загрузке приложения (`F5`), подхватывает только `PROCESSING`-запуски (на случай, если `localStorage` был очищен), старые `DONE` / `FAILED` из БД на `/agent` **не подтягивает**;
  - `loadRunById(id)` — точечная подгрузка одного запуска при явном переходе по `/agent?runId=...`;
  - `dismissRun(id)` / `dismissFinishedRuns()` — ручное скрытие завершённых карточек (удаляет их из стора и `localStorage`);
  - `isRecording` / `pendingNavigationHref` / `requestNavigation(href)` — координация защиты от случайного ухода во время активной записи с микрофона (через `registerCancelRecordingHandler`, без хранения `MediaRecorder` в сторе).
- **API-клиент** (`apps/web/src/features/voice-recording/lib/api.ts`):
  - `submitVoiceRecording`, `submitTextInput` и `fetchRun` переведены на тип `AssistantRunHistoryItem`.

### 3. Навигация и каркас приложения

- **Порядок табов** (`apps/web/src/shared/config/navigation.ts`):
  - `Задачи` (`/tasks`) · `Проекты` (`/projects`) · **`Агент`** (`/agent`, по центру) · `Контент` (`/content`) · `Настройки` (`/settings`).
- **Focused-маршруты и fallback**:
  - `/voice` убран из `isFocusedRoute` — на `/agent` нижняя панель навигации **всегда видна**;
  - `/tasks` — корневая вкладка с `BottomNav`, а `/tasks/new` и `/tasks/[id]` остаются focused (благодаря проверке `pathname.startsWith("/tasks/")`);
  - `getBackFallback` для `/tasks/*` переведён с `/` на `/tasks`, fallback по умолчанию — `/agent`.
- **`AppShell` (`apps/web/src/widgets/app-shell/ui/app-shell.tsx`)**:
  - запускает `syncActiveOnBoot()` при старте и интервал `pollProcessingRuns()` только при наличии `PROCESSING`;
  - синхронизирует `setAgentActive(pathname === "/agent")`;
  - рендерит глобальный `Sheet` подтверждения **«Завершить запись?»** (`Да, завершить и перейти` / `Нет, продолжить запись`) при попытке уйти с `/agent` во время активной записи.
- **`BottomNav` (`apps/web/src/widgets/app-shell/ui/bottom-nav.tsx`)**:
  - минимальная **синяя точка** на иконке `Агент` (пульсирует при `PROCESSING`, сплошная при непрочитанном завершённом результате на другой вкладке, скрыта при активном `/agent`);
  - `useSyncExternalStore` для безопасной гидратации с `localStorage`;
  - перехват кликов через `requestNavigation(href)` во время активной записи.
- **`ScreenHeader` и `QuickActionsSheet`**:
  - fallback/ссылка переведены на `/agent`, переходы перехватываются через `requestNavigation` во время активной записи.

### 4. Экраны и удаление дублей

- **Новый экран `/agent`** (`apps/web/src/app/agent/page.tsx`, `apps/web/src/views/agent/ui/agent-page.tsx`):
  - встроенный переключатель **«Голос / Текст»** (заменил отдельную подстраницу `/voice`);
  - быстрые действия (`+ Задача`, `+ Проект`, `Контент`);
  - карточки активных обработок (`PROCESSING`) с этапом (`Распознавание речи…`, `Очистка и проверка текста…`, `Сохранение результата…`);
  - карточки итогового текста (`DONE`) с кнопками копирования и закрытия (`×`) и карточки ошибок (`FAILED`) с кнопкой `×`, плюс «Скрыть все» при нескольких результатах;
  - блок **«История» намеренно отсутствует** (история живёт в `Настройки → Журнал действий`);
  - `beforeunload`-предупреждение браузера при закрытии/перезагрузке во время записи с микрофона;
  - `useSyncExternalStore` для защиты от hydration mismatch при чтении `localStorage`.
- **Корневой маршрут `/`** (`apps/web/src/app/page.tsx`): серверный `redirect("/agent")`.
- **Новый экран `/tasks`** (`apps/web/src/app/tasks/page.tsx`, `apps/web/src/views/tasks/ui/{tasks-page,tasks-groups}.tsx`):
  - бывшая `SummaryPage`, переименованная в «Задачи»;
  - **3 динамические вкладки** без «Отложенных»: `Сегодня` · `Завтра` · `Просрочено` (группировка по проектам);
  - добавлена кнопка `+` (создание задачи) в `PageHeading`.
- **Удалено**:
  - маршруты `apps/web/src/app/summary/`, `apps/web/src/app/voice/`, `apps/web/src/app/voice/review/`;
  - view `apps/web/src/views/home/`, `apps/web/src/views/summary/`, `apps/web/src/views/voice/`, `apps/web/src/views/voice-review/`;
  - компонент `apps/web/src/features/voice-recording/ui/dictation-cta.tsx` и его экспорт.
- **Попутные правки**:
  - в `apps/web/src/features/task-form/ui/task-form.tsx` редирект после отмены переведён на `/tasks` и исправлен баг `` `/projects/${existingTask?.projectId ?? "/"}` `` → `/tasks` при отсутствии `projectId`;
  - обновлены тексты/ссылки в `apps/web/src/app/not-found.tsx` и `apps/web/src/views/settings/ui/settings-bot-commands-page.tsx` («Утренняя сводка» в настройках уведомлений и команда `/summary` бота оставлены без изменений).

---

## Точки расширения

- **Подтверждения и сообщения агента на `/agent`:** карточки `DONE` можно заменить/расширить на карточки предложений (`proposals`) и уточняющих вопросов агента, оставив тот же жизненный цикл `PROCESSING → результат → действие/скрытие`.
- **Вкладка «Отложенные» в `/tasks`:** добавляется четвёртым табом поверх существующего `TasksPage` после появления модели/логики отложенных задач.
- **Хранение задач и проектов в БД + крон просрочек:** отдельный этап (в текущих изменениях `useTaskStore` и `useProjectStore` остаются клиентскими).
