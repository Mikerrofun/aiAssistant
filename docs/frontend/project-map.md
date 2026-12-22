# Карта проекта (frontend)

## Стек и принцип

Next.js 16 (App Router) + React 19 + TypeScript, состояние — Zustand 5, стили — Tailwind CSS v4 (токены в `src/app/globals.css`), иконки — `lucide-react`. Backend и API нет: все данные лежат в клиентских Zustand-сторах, при старте их заполняет демо-слой `src/mock`. Перезагрузка страницы сбрасывает состояние к демо-данным.

## Структура (FSD-слои)

```
src/
├── app/        маршруты App Router; page.tsx — тонкие обёртки над views
├── views/      композиция экранов по маршрутам
├── widgets/    каркас приложения: app-shell, шапка, навигация, меню действий
├── features/   пользовательские сценарии (хук в model/, UI в ui/)
├── entities/   доменные сущности: типы + Zustand-стор + карточки
├── shared/     UI-кит (shared/ui), утилиты (shared/lib), конфиги (shared/config)
└── mock/       демо-данные и подмена демо-действий
public/mock/    обложки постов для демо
docs/           эта документация
```

|Слой|Что содержит|Ключевые файлы|
|---|---|---|
|`app`|маршруты и корневой layout|`layout.tsx` (шрифты Inter/Manrope, metadata, `<AppShell>`), `globals.css`, `not-found.tsx`|
|`views`|экраны, собирающие features и entities|`home`, `projects`, `project-detail`, `project-create`, `summary`, `content`, `content-generate`, `post-draft`, `post-versions`, `sources`, `task-form`, `voice`, `voice-review`, `settings`, `audit`|
|`widgets`|оболочка «телефона» (max-w 430px)|`app-shell/ui/app-shell.tsx`, `screen-header.tsx`, `bottom-nav.tsx`, `quick-actions-sheet.tsx`|
|`features`|сценарии|`voice-recording`, `voice-draft-review`, `content-generation`, `post-editor`, `marketing-ideas`, `sources`, `task-form`, `project-form`, `project-entries`|
|`entities`|доменные модели|`task`, `project`, `marketing`, `audit`, `billing`, `settings`|
|`shared`|переиспользуемое без домена|`ui/*` (button, card, field, sheet, sticky-bar…), `lib/date.ts`, `lib/id.ts`, `lib/cn.ts`, `lib/motion.ts`, `config/navigation.ts`, `config/app.ts`|
|`mock`|демо-режим|`install.ts`, `config.ts`, `data/*`, `demo/content.ts`|

## Маршруты

|Маршрут|View|Назначение|
|---|---|---|
|`/`|`HomePage`|приветствие, CTA «Диктовать задачу», задачи на сегодня, топ-проекты|
|`/projects`|`ProjectsPage`|список проектов|
|`/projects/new`|`ProjectCreatePage`|создание проекта (focused-маршрут)|
|`/projects/[id]`|`ProjectDetailPage`|обзор, материалы, задачи, меню проекта|
|`/summary`|`SummaryPage`|сводка задач: сегодня / завтра / просрочено, группировка по проектам|
|`/content`|`ContentPage`|табы: идеи, отложенные, публикации|
|`/content/generate`|`ContentGeneratePage`|генерация публикации (`?mode=sources\|link\|own`)|
|`/content/posts/[id]`|`PostDraftPage`|редактор черновика|
|`/content/posts/[id]/versions`|`PostVersionsPage`|история версий поста|
|`/content/sources`|`SourcesPage`|источники контента (каналы и медиа)|
|`/tasks/new`|`TaskCreatePage`|создание задачи (focused-маршрут)|
|`/tasks/[id]`|`TaskEditPage`|редактирование задачи (focused-маршрут)|
|`/voice`|`VoicePage`|экран голосовой записи (focused-маршрут)|
|`/voice/review`|`VoiceReviewPage`|проверка голосовых черновиков (focused-маршрут)|
|`/settings`|`SettingsPage`|разделы настроек|
|`/settings/profile`, `/ai`, `/notifications`, `/storage`, `/balance`, `/bot-commands`, `/audit`|`Settings*Page`, `AuditPage`|подстраницы настроек; `/settings/audit` — журнал действий|

## Доменные сущности

|Сущность|Стор и состояние|Основные действия|
|---|---|---|
|`entities/task`|`useTaskStore`: `tasks`, `voiceDraft`, `voiceRecordingSeconds`|`toggleTask`, `createTask`, `updateTask`, `setTaskStatus`, `setPriority`, `resetVoiceDraft`, `updateVoiceDraft`, `confirmVoiceDraft`|
|`entities/project`|`useProjectStore`: `projects`, `entries`|`createProject`, `updateProject`, `setArchived`, `addEntry`|
|`entities/marketing`|`useMarketingStore`: `ideas`, `posts`, `sources`, `lastDigestDate`|`rejectIdea`, `deferIdea`, `deferIdeaUntil`, `createPostFromIdea`, `createPostFromOwn`, `revisePost`, `updatePostText`, `regenerateImage`, `approvePost`, `rejectPost`, `addSource`, `toggleSource`|
|`entities/audit`|`useAuditStore`: `events`|`log({ category, title, detail?, outcome? })`|
|`entities/settings`|`useSettingsStore`: `userName`, правила напоминаний, ретеншн и т. д.|`updateSettings(patch)`|
|`entities/billing`|`useBillingStore`: `balance`, `operations`|только чтение (заполняется mock)|

Типы и подписи статусов лежат рядом со сторами (`model/types.ts`), карточки — в `ui/` (`TaskItem`, `ProjectCard`, `EntryCard`, `IdeaCard`, `PostCard`).

## Как собирается приложение

1. `src/app/layout.tsx` подключает шрифты (`Inter`, `Manrope`) и оборачивает всё в `<AppShell>`.
2. `AppShell` (`src/widgets/app-shell/ui/app-shell.tsx`) — клиентский компонент. На уровне модуля он вызывает `installMockData()` (один раз, флаг на `globalThis` + `MOCK_ENABLED`), затем рендерит `ScreenHeader`, прокручиваемый `<main>`, `BottomNav` и `QuickActionsSheet`.
3. `BottomNav` показывает 5 табов из `NAV_TABS` (`/`, `/projects`, `/summary`, `/content`, `/settings`). На focused-маршрутах (`isFocusedRoute` в `src/shared/config/navigation.ts`: `/voice*`, `/tasks/*`, `/projects/new`, `/content/generate`, `/content/posts/*/versions`) навигация скрыта.
4. При смене `pathname` `AppShell` закрывает меню и скроллит `<main>` наверх; `key={pathname}` перезапускает анимацию появления страницы.
5. Страница (`app/*/page.tsx`) импортирует view; view берёт данные и действия из сторов через селекторы (`useTaskStore((s) => s.tasks)`), а интерактив делегирует feature-хукам (`useGenerateForm`, `usePostEditor`, `useVoiceDraftReview`, `useVoiceRecorder`).

## Демо-слой `src/mock`

- `config.ts` — `MOCK_ENABLED = true`; при `false` сторы остаются пустыми, приложение показывает empty states.
- `data/*` — seed-генераторы: задачи, проекты и записи, идеи/посты/источники, события аудита, настройки, баланс, голосовые черновики.
- `install.ts` — `installMockData()`: заполняет сторы через `setState` и подменяет действия:
  - `useTaskStore.resetVoiceDraft` → заново кладёт seed-черновики и `MOCK_RECORDING_SECONDS = 24`;
  - `useMarketingStore.createPostFromIdea`, `createPostFromOwn`, `revisePost` → демо-генерация текста и обложек (`demo/content.ts`: `buildPostText`, `reviseText`, `pickCoverImages`).
- Сторы не импортируют `mock`: без него работают базовые реализации (без ИИ и обложек).
- Отключение/удаление описано в `src/mock/README.md`.

## Где что менять

|Задача|Куда смотреть|
|---|---|
|Новая страница|`src/app/<route>/page.tsx` → `src/views/<name>/ui/<name>-page.tsx` → при необходимости feature и entity|
|Новый таб/маршрут навигации|`src/shared/config/navigation.ts` (`NAV_TABS`, `isFocusedRoute`, `getBackFallback`)|
|Новые данные или вызов API|Заменить `installMockData()` загрузкой с backend и вызывать API в actions сторов `src/entities/*/model/store.ts`|
|Новая предметная операция|Добавить action в стор сущности + хук в `src/features/<name>/model/` + UI в `src/features/<name>/ui/`|
|Общие стили и токены|`src/app/globals.css`|
|Формат дат и ключей дней|`src/shared/lib/date.ts` (таймзона — `src/shared/config/app.ts`)|

## Документация по фичам

- Голосовые задачи (запись → проверка черновиков → задачи): `docs/frontend/feature/voice-tasks.md`
- Контент (генерация публикации → редактор черновика): `docs/frontend/feature/content-generation.md`
- Планы: `docs/frontend/plan/`, заметки по рефакторингу: `docs/frontend/refactoring/`
