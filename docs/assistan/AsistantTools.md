# AsistantTools — реестр инструментов и намерений ассистента

**Дата сверки с кодом:** 24.12.2026

Источники:
- `ASSISTANT_TOOLS` в [`apps/api/src/shared/db/seed.ts`](../../apps/api/src/shared/db/seed.ts) (сидятся в колонку `assistants.tools`);
- §5.3 в [`docs/MainPlan.md`](../MainPlan.md).

## Обозначения

- ✅ — реализовано
- ❌ — не реализовано (только описано в `seed.ts` и `MainPlan.md`)

---

## 1. Инструменты / намерения ассистента (`ASSISTANT_TOOLS`)

### Задачи

| Статус | Инструмент | Описание |
|---|---|---|
| ❌ | `task.create` | Создать одну или несколько задач |
| ❌ | `task.update` | Изменить существующую задачу |
| ❌ | `task.complete` | Отметить задачу выполненной |
| ❌ | `task.cancel` | Отменить задачу |
| ❌ | `task.delete` | Убрать задачу из активной видимости |

### Проекты

| Статус | Инструмент | Описание |
|---|---|---|
| ❌ | `project.create` | Создать проект |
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
| ❌ | `unknown` | Не удалось надёжно определить действие |

> **Примечание:** записи выше сейчас только добавляются в `assistants.tools` при сиде БД. Главный AI-оркестратор, обработчики инструментов, механизм подтверждений (`pending_actions`) и таблицы проектов/задач/файлов/маркетинга ещё не реализованы.

---

## 2. Реализованные HTTP-ручки ассистента (для ориентира)

| Статус | Эндпоинт | Назначение | Файл |
|---|---|---|---|
| ✅ | `POST /api/voice/transcriptions` | Приём аудио, фоновый запуск STT + валидации (`202 Accepted`) | `apps/api/src/app/routes/voice.routes.ts` |
| ✅ | `POST /api/assistant/text-inputs` | Приём текста, фоновый запуск валидации (`202 Accepted`) | `apps/api/src/app/routes/text.routes.ts` |
| ✅ | `GET /api/assistant/runs` | Список успешных (`DONE`) прогонов | `apps/api/src/app/routes/runs.routes.ts` |
| ✅ | `GET /api/assistant/runs/history` | История прогонов со всеми статусами | `apps/api/src/app/routes/runs.routes.ts` |
| ✅ | `GET /api/assistant/runs/:id` | Состояние конкретного прогона по ID | `apps/api/src/app/routes/runs.routes.ts` |
| ✅ | `GET /api/assistant/settings` | Чтение настройки `contextTtlMinutes` | `apps/api/src/app/routes/settings.routes.ts` |
| ✅ | `PATCH /api/assistant/settings` | Обновление настройки `contextTtlMinutes` | `apps/api/src/app/routes/settings.routes.ts` |
| ✅ | `GET /api/assistant/models` | Публичная конфигурация моделей и цепочек (также проксируется в Next.js: `apps/web/src/app/api/assistant/models/route.ts`) | `apps/api/src/app/routes/models.routes.ts` |
| ✅ | `GET /health` | Проверка доступности API | `apps/api/src/app/app.ts` |
| ❌ | `/api/telegram/webhook` | Приём обновлений Telegram Bot API (упомянут как пример в `MainPlan.md`) | — |
