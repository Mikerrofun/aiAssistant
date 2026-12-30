# AsistantTools — реестр инструментов и намерений ассистента

**Дата сверки с кодом:** 30.12.2026

Источники:
- `ASSISTANT_TOOLS` в [`apps/api/src/shared/db/seed.ts`](../../apps/api/src/shared/db/seed.ts) (сидятся в колонку `assistants.tools`);
- §5.3 в [`docs/MainPlan.md`](../MainPlan.md);
- план Фазы 1 в [`docs/FirstandRefactoring/plan/FirstandRefactoring.md`](../FirstandRefactoring/plan/FirstandRefactoring.md).

## Обозначения

- ✅ — реализовано
- ❌ — не реализовано (запланировано в `seed.ts` и `MainPlan.md`)

---

## 1. Инструменты / намерения ассистента (`ASSISTANT_TOOLS`)

### Задачи

| Статус | Инструмент | Описание |
|---|---|---|
| ✅ | `task.create` | Создать одну задачу (черновик в `pending_actions` с подтверждением в `tasks`) |
| ❌ | `task.update` | Изменить существующую задачу |
| ❌ | `task.complete` | Отметить задачу выполненной |
| ❌ | `task.cancel` | Отменить задачу |
| ❌ | `task.delete` | Убрать задачу из активной видимости |

### Проекты

| Статус | Инструмент | Описание |
|---|---|---|
| ❌ | `project.create` | Создать корневой проект |
| ❌ | `project.create_subproject` | Создать подпроект (уровень 2) внутри одного из корневых проектов (`parentProjectId`, ограничение глубины ≤ 2) |
| ❌ | `project.add_information` | Добавить заметку, решение, договорённость или материал |
| ❌ | `project.update_information` | Обновить существующую запись проекта |
| ❌ | `project.search` | Найти информацию в проекте |
| ❌ | `project.archive` | Архивировать проект |
| ❌ | `project.restore` | Восстановить проект |

### Файлы

| Статус | Инструмент | Описание |
|---|---|---|
| ❌ | `file.attach` | Обработать вложение и предложить сохранение |

### Маркетинг

| Статус | Инструмент | Описание |
|---|---|---|
| ❌ | `marketing.idea_input` | Передать собственную идею |
| ❌ | `marketing.source_input` | Передать ссылку или материал |
| ❌ | `marketing.generate` | Запустить генерацию после подтверждения |
| ❌ | `marketing.revise` | Запросить исправление текста |
| ❌ | `marketing.image_regenerate` | Запросить новое изображение |

### Служебные

| Статус | Инструмент | Описание |
|---|---|---|
| ❌ | `clarification` | Ответить на уточняющий вопрос |
| ✅ | `unknown` | Не удалось надёжно определить действие (завершение прогона без `pending_action`) |

---

## 2. HTTP-ручки API

| Статус | Эндпоинт | Назначение | Файл |
|---|---|---|---|
| ✅ | `POST /api/voice/transcriptions` | Приём аудио, фоновый запуск STT + валидации + `CommandRun` (`202 Accepted`) | `apps/api/src/app/routes/voice.routes.ts` |
| ✅ | `POST /api/assistant/text-inputs` | Приём текста, фоновый запуск валидации + `CommandRun` (`202 Accepted`) | `apps/api/src/app/routes/text.routes.ts` |
| ✅ | `GET /api/assistant/runs` | Список успешных (`DONE`) прогонов | `apps/api/src/app/routes/runs.routes.ts` |
| ✅ | `GET /api/assistant/runs/history` | История прогонов со всеми статусами | `apps/api/src/app/routes/runs.routes.ts` |
| ✅ | `GET /api/assistant/runs/:id` | Состояние конкретного прогона по ID (включая `pendingActionId`) | `apps/api/src/app/routes/runs.routes.ts` |
| ✅ | `GET /api/assistant/settings` | Чтение настройки `contextTtlMinutes` | `apps/api/src/app/routes/settings.routes.ts` |
| ✅ | `PATCH /api/assistant/settings` | Обновление настройки `contextTtlMinutes` | `apps/api/src/app/routes/settings.routes.ts` |
| ✅ | `GET /api/assistant/models` | Публичная конфигурация моделей и цепочек (проксируется в Next.js) | `apps/api/src/app/routes/models.routes.ts` |
| ✅ | `GET /api/projects` | Список корневых проектов с вложенными `subprojects[]` и счётчиками задач дерева | `apps/api/src/app/routes/projects.routes.ts` |
| ✅ | `GET /api/projects/:id` | Карточка проекта/подпроекта с `parent`, `subprojects[]`, задачами и заметками | `apps/api/src/app/routes/projects.routes.ts` |
| ✅ | `POST /api/projects` | Создание корневого проекта или подпроекта (`parentId`, глубина ≤ 2) | `apps/api/src/app/routes/projects.routes.ts` |
| ✅ | `PATCH /api/projects/:id` | Обновление метаданных проекта (`name`, `description`, `profile`, `roleSummary`, `rules`, `priority`, `lifecycle`) | `apps/api/src/app/routes/projects.routes.ts` |
| ✅ | `POST /api/projects/:id/archive` | Архивирование проекта | `apps/api/src/app/routes/projects.routes.ts` |
| ✅ | `POST /api/projects/:id/restore` | Восстановление проекта из архива | `apps/api/src/app/routes/projects.routes.ts` |
| ✅ | `GET /api/projects/:id/notes` | Список заметок/договорённостей проекта с фильтрами | `apps/api/src/app/routes/project-notes.routes.ts` |
| ✅ | `POST /api/projects/:id/notes` | Создание заметки (для `AGREEMENT` дефолт `TENTATIVE`) | `apps/api/src/app/routes/project-notes.routes.ts` |
| ✅ | `PATCH /api/project-notes/:id` | Редактирование заметки | `apps/api/src/app/routes/project-notes.routes.ts` |
| ✅ | `POST /api/project-notes/:id/confirm-agreement` | Перевод договорённости в `CONFIRMED` | `apps/api/src/app/routes/project-notes.routes.ts` |
| ✅ | `POST /api/project-notes/:id/supersede` | Замена записи новой версией с сохранением истории (`REVISED`) | `apps/api/src/app/routes/project-notes.routes.ts` |
| ✅ | `POST /api/project-notes/:id/archive` | Архивация заметки | `apps/api/src/app/routes/project-notes.routes.ts` |
| ✅ | `GET /api/tasks` | Единый список задач с фильтрами и приоритетом корневого проекта | `apps/api/src/app/routes/tasks.routes.ts` |
| ✅ | `GET /api/tasks/:id` | Получение задачи по ID | `apps/api/src/app/routes/tasks.routes.ts` |
| ✅ | `POST /api/tasks` | Создание задачи | `apps/api/src/app/routes/tasks.routes.ts` |
| ✅ | `PATCH /api/tasks/:id` | Редактирование задачи (включая `owner`, `assignee`, `nextStep`) | `apps/api/src/app/routes/tasks.routes.ts` |
| ✅ | `POST /api/tasks/:id/status` | Смена статуса задачи | `apps/api/src/app/routes/tasks.routes.ts` |
| ✅ | `GET /api/pending-actions` | Список ожидающих подтверждения (и истёкших при `includeExpired=true`) | `apps/api/src/app/routes/pending-actions.routes.ts` |
| ✅ | `GET /api/pending-actions/:id` | Детальная карточка `pending_action` | `apps/api/src/app/routes/pending-actions.routes.ts` |
| ✅ | `PATCH /api/pending-actions/:id` | Редактирование черновика с серверной перевалидацией | `apps/api/src/app/routes/pending-actions.routes.ts` |
| ✅ | `POST /api/pending-actions/:id/confirm` | Атомарное идемпотентное подтверждение (создание задачи в `tasks`) | `apps/api/src/app/routes/pending-actions.routes.ts` |
| ✅ | `POST /api/pending-actions/:id/cancel` | Отмена черновика | `apps/api/src/app/routes/pending-actions.routes.ts` |
| ✅ | `GET /health` | Проверка доступности API | `apps/api/src/app/app.ts` |
| ❌ | `/api/telegram/webhook` | Приём обновлений Telegram Bot API (упомянут как пример в `MainPlan.md`) | — |
