# Main Frontend Vision — фронтенд AI-ассистента

> Общий документ по всему фронтенду (Main Frontend Vision): архитектура, маршруты, Zustand-сторы, фичи, потоки данных и демо-слой.
> Не дробится по фичам и агентам — весь фронт описан здесь. Всё остальное — детализация ниже. Дата: 22.12.2026.

---

## 1. Коротко о приложении

- **Что это:** мобильный мини-апп (оболочка «телефона», `max-w-[430px]`) — ИИ-ассистент для задач, проектов и контента.
- **Стек:** Next.js 16 (App Router) + React 19 + TypeScript 7, состояние — **Zustand 5**, стили — **Tailwind CSS v4** (токены в `src/app/globals.css`), иконки — `lucide-react`, утилиты классов — `clsx` + `tailwind-merge` (`shared/lib/cn.ts`).
- **Backend/API/БД нет.** Все данные живут в клиентских Zustand-сторах. При старте их заполняет демо-слой `src/mock`. Перезагрузка страницы сбрасывает всё к демо-данным — персистентности (localStorage, сервер) нет.
- **Пользовательские сценарии** (формы, запись, генерация, редактор) инкапсулированы в фичах: хук в `model/`, UI в `ui/`.

---

## 2. Структура кода (FSD-слои)

```
src/
├── app/        маршруты App Router; page.tsx — тонкие обёртки над views (+ layout, globals.css)
├── views/      композиция экранов: home, projects, project-detail, project-create, summary,
│               content, content-generate, post-draft, post-versions, sources, task-form,
│               voice, voice-review, settings, audit
├── widgets/    каркас: app-shell (телефон + header + main + nav + quick-actions)
├── features/   сценарии: voice-recording, voice-draft-review, content-generation, post-editor,
│               marketing-ideas, sources, task-form, project-form, project-entries
├── entities/   доменные модели: task, project, marketing, audit, billing, settings
│               (model/types.ts — типы и подписи, model/store.ts — Zustand, ui/ — карточки)
├── shared/     ui/* (кит), lib/{cn,date,id,motion}.ts, config/{app,navigation}.ts
└── mock/       демо-слой: config.ts, install.ts, data/*, demo/content.ts
public/mock/    обложки постов для демо
docs/           документация (карта — docs/README.md; этот файл — docs/frontend/MAIN_FRONTEND_VISION.md)
```

| Слой | Ответственность | Ключевые файлы |
|---|---|---|
| `app` | Маршруты и корневой layout (шрифты Inter/Manrope, metadata, `<AppShell>`) | `layout.tsx`, `globals.css`, `not-found.tsx` |
| `views` | Экраны: читают сторы селекторами, собирают entities/ui + features | `views/*/ui/*-page.tsx` |
| `widgets` | Каркас «телефона»: `app-shell`, `screen-header`, `bottom-nav`, `quick-actions-sheet` | `src/widgets/app-shell/ui/app-shell.tsx` |
| `features` | Сценарий: хук (`model/`) + UI (`ui/`) + `index.ts` | `features/*/model/*.ts` |
| `entities` | Типы, стор, карточки (доменная модель) | `entities/*/model/{types,store}.ts` |
| `shared` | UI-кит без домена, даты, id, конфиги | `shared/ui/*`, `shared/lib/date.ts`, `shared/config/navigation.ts` |
| `mock` | Демо-данные и подмена демо-действий | `mock/install.ts`, `mock/data/*`, `mock/demo/content.ts` |

---

## 3. Каркас приложения и навигация

### Как собирается приложение (boot)

1. `src/app/layout.tsx` подключает шрифты (`Inter`, `Manrope`) и оборачивает всё в `<AppShell>`.
2. `AppShell` (`src/widgets/app-shell/ui/app-shell.tsx`) — клиентский компонент. **На уровне модуля** один раз вызывает `installMockData()` (флаг на `globalThis` + `MOCK_ENABLED`), до первого рендера.
3. Рендерит `ScreenHeader`, прокручиваемый `<main>`, `BottomNav` и `QuickActionsSheet`.
4. При смене `pathname` `AppShell` закрывает меню и скроллит `<main>` наверх; `key={pathname}` перезапускает анимацию появления страницы.
5. Страница (`app/*/page.tsx`) импортирует view; view берёт данные и действия из сторов через селекторы (`useTaskStore((s) => s.tasks)`) и делегирует интерактив feature-хукам (`useGenerateForm`, `usePostEditor`, `useVoiceDraftReview`, `useVoiceRecorder`).

```
layout.tsx → AppShell (installMockData() → сторы заполнены)
               ├── ScreenHeader (заголовок, назад)
               ├── <main key={pathname}> app/<route>/page.tsx → views/<screen>/ui/*-page.tsx
               ├── BottomNav (5 табов, скрывается на focused-маршрутах)
               └── QuickActionsSheet (быстрые действия)
```

### Маршруты

| Маршрут | View | Назначение | Focused |
|---|---|---|---|
| `/` | `HomePage` | приветствие, CTA «Диктовать задачу», задачи на сегодня, топ-проекты | — |
| `/projects` | `ProjectsPage` | список проектов | — |
| `/projects/new` | `ProjectCreatePage` | создание проекта | да |
| `/projects/[id]` | `ProjectDetailPage` | обзор, материалы, задачи, меню проекта | — |
| `/summary` | `SummaryPage` | сводка задач: сегодня / завтра / просрочено, по проектам | — |
| `/content` | `ContentPage` | табы: идеи, отложенные, публикации | — |
| `/content/generate` | `ContentGeneratePage` | генерация публикации (`?mode=sources\|link\|own`) | да |
| `/content/posts/[id]` | `PostDraftPage` | редактор черновика | — |
| `/content/posts/[id]/versions` | `PostVersionsPage` | история версий поста | да |
| `/content/sources` | `SourcesPage` | источники контента (каналы и медиа) | — |
| `/tasks/new` | `TaskCreatePage` | создание задачи | да |
| `/tasks/[id]` | `TaskEditPage` | редактирование задачи | да |
| `/voice` | `VoicePage` | экран голосовой записи | да |
| `/voice/review` | `VoiceReviewPage` | проверка голосовых черновиков | да |
| `/settings` | `SettingsPage` | разделы настроек | — |
| `/settings/profile`, `/ai`, `/notifications`, `/storage`, `/balance`, `/bot-commands` | `Settings*Page` | подстраницы настроек | — |
| `/settings/audit` | `AuditPage` | журнал действий | — |

### Навигация (`src/shared/config/navigation.ts`)

- `NAV_TABS` — 5 табов: `/` (Главная), `/projects`, `/summary`, `/content`, `/settings`.
- `isFocusedRoute(pathname)` — скрывает `BottomNav` на: `/voice*`, `/tasks/*`, `/projects/new`, `/content/generate`, `/content/posts/*/versions`.
- `isTabActive(pathname, href)` — подсветка активного таба.
- `getBackFallback(pathname)` — куда ведёт «назад», если истории нет: `/voice/review → /voice`, `/voice* → /`, `/tasks/* → /`, `/projects/* → /projects`, `.../versions → .../post`, `/content/* → /content`, `/settings/* → /settings`, иначе `/`.
- `src/shared/config/app.ts` — `APP_NAME`, `TIME_ZONE = "Europe/Moscow"`.

---

## 4. Сторы: где лежит вся логика данных

Все сторы — **Zustand 5**, создаются через `create<T>()` в `entities/*/model/store.ts`. Состояние хранится в памяти процесса, не персистится. Действия синхронно мутируют состояние через `set`/`get`. UI подписывается **селекторами**, поэтому ререндерятся только затронутые поля.

Правило зависимостей: **`entities` не импортируют `features`, `views` и `mock`.** Зависимость идёт только сверху вниз: `views/features → entities → shared`.

### 4.1. `useTaskStore` — `src/entities/task/model/store.ts`

```ts
interface TaskState {
  tasks: Task[];
  voiceDraft: VoiceDraftTask[];
  voiceRecordingSeconds: number;
  toggleTask(id): void;
  createTask(input: TaskInput): string;
  updateTask(id, input: TaskInput): void;
  setTaskStatus(id, status: TaskStatus): void;
  setPriority(id, priority: TaskPriority): void;
  resetVoiceDraft(): void;
  updateVoiceDraft(id, patch: Partial<VoiceDraftTask>): void;
  confirmVoiceDraft(): number;
}
```

- `tasks: Task[]` — основной массив задач. Поля `Task`: `id, title, description?, projectId: string|null, dueDate (YYYY-MM-DD), dueTime?, dateApproximate?, priority, status, reminder, reminderTime?, completedAt?, createdAt, updatedAt`.
  - `TaskStatus = "IN_PROGRESS" | "COMPLETED" | "CANCELLED"`, `TaskPriority = "NORMAL" | "URGENT"`, `TaskReminder = "NONE" | "DAY_BEFORE" | "ON_DUE_DATE" | "CUSTOM"`.
  - Подписи: `TASK_STATUS_LABELS`, `TASK_PRIORITY_LABELS`, `TASK_REMINDER_LABELS`.
- `toggleTask(id)` — переключает `COMPLETED ⇄ IN_PROGRESS`, ставит/сбрасывает `completedAt`, обновляет `updatedAt`.
- `createTask(input)` — создаёт задачу, кладёт в **начало** `tasks`, возвращает `id`. Если `status === "COMPLETED"`, сразу ставит `completedAt`; `reminderTime` сохраняется только при `reminder === "CUSTOM"`.
- `updateTask(id, input)` — заменяет пользовательские поля; `completedAt` сохраняется при повторном редактировании завершённой задачи.
- `setTaskStatus(id, status)` / `setPriority(id, priority)` — точечные изменения.
- `confirmVoiceDraft()` — атомарно превращает выбранные черновики (с заполненным `projectId`) в задачи: `status: "IN_PROGRESS"`, `reminder: "DAY_BEFORE"`, `description: ""`, кладёт их в начало `tasks`, очищает `voiceDraft` и `voiceRecordingSeconds`, возвращает число созданных. Если ничего не выбрано — `0`.
- `voiceDraft: VoiceDraftTask[]` — `{ id, selected, title, projectId: string|null, dueDate, dueTime?, priority }` — черновики задач из голосовой диктовки.
- `updateVoiceDraft(id, patch)` — правка одного черновика (название, проект, дата, время, приоритет, `selected`).
- `resetVoiceDraft()` — базовая версия очищает черновики и секунды; демо-версия (`installMockData`) перезаполняет seed-черновиками и `24` секундами.

### 4.2. `useProjectStore` — `src/entities/project/model/store.ts`

```ts
interface ProjectState {
  projects: Project[];
  entries: ProjectEntry[];
  createProject(input: ProjectInput): string;
  updateProject(id, input: ProjectInput): void;
  setArchived(id, archived: boolean): void;
  addEntry(input): string;
}
```

- `Project`: `{ id, name, description, profile, archived, createdAt }`. `createdAt` здесь — ключ дня `YYYY-MM-DD` (не ISO), для сортировок/дат.
- `ProjectEntry`: `{ id, projectId, kind, title, body, createdAt }`; `kind: "NOTE" | "DECISION" | "AGREEMENT" | "MATERIAL" | "CONTEXT"` (`PROJECT_ENTRY_KIND_LABELS`).
- `entries` — плоский массив всех записей, связь с проектом через `projectId`; записи добавляются в начало.
- `setArchived` — архивация/восстановление проекта (UI скрывает архивные из выбора проектов, но задачи остаются).

### 4.3. `useMarketingStore` — `src/entities/marketing/model/store.ts`

```ts
interface MarketingState {
  ideas: Idea[]; posts: Post[]; sources: Source[]; lastDigestDate: string;
  rejectIdea(id): void;
  deferIdea(id, days: number): void;
  deferIdeaUntil(id, dateKey: string): void;
  createPostFromIdea(ideaId: string): string | null;
  createPostFromOwn(input: OwnMaterialInput): string;
  revisePost(postId, remark): void;
  updatePostText(postId, text): void;
  regenerateImage(postId): void;
  approvePost(postId): void;
  rejectPost(postId): void;
  addSource(input: { kind: SourceChannelKind; title; handle }): void;
  toggleSource(id): void;
}
```

- **Идеи.** `Idea`: `{ id, title, summary, sourceKind: "TELEGRAM"|"MAX"|"WEB"|"OWN", sourceLabel, sourceUrl?, discoveredAt, status: IdeaStatus, deferredUntil?, deferredByUser?, postId? }`.
  - Жизненный цикл: `IDEA → DEFERRED` (`deferIdeaUntil`), `IDEA → GENERATED` (при создании поста, появляется `postId`), `GENERATED → APPROVED/REJECTED` (вместе с постом), любой → `REJECTED` (`rejectIdea`).
  - `deferIdea(id, days)` = `deferIdeaUntil(id, today + days)`; ставит `status: "DEFERRED"`, `deferredUntil`, `deferredByUser: true`.
- **Посты.** `Post`: `{ id, ideaId?, title, status: "GENERATED"|"APPROVED"|"REJECTED", text, imageUrl, imageOptions: string[], imageVersion, sourceLabel?, versions: PostVersion[], createdAt, updatedAt }`.
  - `PostVersion`: `{ id, version, text, note?, createdAt }`. Номер версии = `max(version) + 1`.
  - `createPostFromIdea(ideaId)` — если `idea.postId` указывает на существующий пост, и он не `REJECTED` → вернуть его `id` (новый не создавать). Иначе создать `Post` со статусом `GENERATED`, первой версией (`note: "Черновик по идее"`), перевести идею в `GENERATED` и связать `postId`. Нет идеи → `null`. Базовая версия берёт `text = idea.summary`, без обложек.
  - `createPostFromOwn({ title, notes, sourceLabel })` — создать пост напрямую (ссылка/свои материалы), `sourceLabel` по умолчанию `"Свои материалы"`, первая версия `note: "Черновик по своим материалам"` либо `"Черновик по ссылке"`.
  - `revisePost(postId, remark)` — **база**: добавляет версию с текущим текстом и `note: remark` (текст не меняет). **Демо**: генерирует новый текст `reviseText(post.text, remark)`, обновляет `post.text` и добавляет версию с этим текстом.
  - `updatePostText(postId, text)` — ручная правка: обновляет `text` и добавляет версию с `note: "Ручная правка"`.
  - `regenerateImage(postId)` — `imageVersion + 1`, берёт `imageOptions[nextVersion % imageOptions.length]`; если `imageOptions` пуст — ничего не делает.
  - `approvePost` / `rejectPost` — ставят статус посту **и связанной идее** (`post.ideaId`), если она есть.
- **Источники.** `Source`: `{ id, kind: "TELEGRAM"|"MAX"|"WEB", title, handle, enabled }`. `addSource` добавляет в конец с `enabled: true`; `toggleSource` переключает `enabled`.
- `lastDigestDate` — ключ дня последней подборки идей (для подписи/индикатора в `ContentPage`).

### 4.4. `useAuditStore` — `src/entities/audit/model/store.ts`

```ts
interface AuditState {
  events: AuditEvent[];
  log(input: { category: AuditCategory; title: string; detail?: string; outcome?: AuditOutcome }): void;
}
```

- `AuditEvent`: `{ id, category, title, detail?, outcome, createdAt (ISO) }`.
- `AuditCategory = "TASK" | "PROJECT" | "CONTENT" | "VOICE" | "SETTINGS"`, `AuditOutcome = "DONE" | "CANCELLED" | "ERROR"` (по умолчанию `DONE`).
- Новые события добавляются в начало `events`. Это **сквозной журнал**: события пишут фичи и view почти всех доменов (см. матрицу ниже).

### 4.5. `useSettingsStore` — `src/entities/settings/model/store.ts`

- Поля = `UserSettings`: `userName`, `telegramUsername`, `morningSummaryEnabled`, `morningSummaryTime` (`"08:30"`), `reminderRule: "DAY_BEFORE"|"ON_DUE_DATE"`, `overdueControlEnabled`, `historyEnabled`, `dialogContextTtl: "THIRTY_MIN"|"ONE_HOUR"|"THREE_HOURS"`, `archiveRetention: "SIX_MONTHS"|"ONE_YEAR"|"FOREVER"`, `tempFilesRetention: "SEVEN_DAYS"|"THIRTY_DAYS"|"NINETY_DAYS"`.
- `updateSettings(patch: Partial<UserSettings>)` — мержит патч в корень состояния (`set(patch)`). Подписи значений — `REMINDER_RULE_LABELS`, `DIALOG_CONTEXT_LABELS`, `ARCHIVE_RETENTION_LABELS`, `TEMP_FILES_RETENTION_LABELS`.

### 4.6. `useBillingStore` — `src/entities/billing/model/store.ts`

- `{ balance: number; operations: BillingOperation[] }` — **только чтение**, действий нет; заполняется демо-слоем.
- `BillingOperation`: `{ id, kind: "VOICE"|"CONTENT"|"IDEAS"|"TOTAL", title, subtitle, amount }`; `formatRubles(amount)` — форматирование суммы.

### 4.7. Сводка по сторам

| Стор | Файл | Состояние | Действия | Кто пишет |
|---|---|---|---|---|
| `useTaskStore` | `entities/task/model/store.ts` | `tasks`, `voiceDraft`, `voiceRecordingSeconds` | CRUD задач, статус/приоритет, черновики | `task-form`, `voice-draft-review`, `voice`, `home`, `summary`, `projects`/`project-detail` (toggle), `mock` |
| `useProjectStore` | `entities/project/model/store.ts` | `projects`, `entries` | `createProject`, `updateProject`, `setArchived`, `addEntry` | `project-form`, `project-entries`, `projects`, `project-detail`, `mock` |
| `useMarketingStore` | `entities/marketing/model/store.ts` | `ideas`, `posts`, `sources`, `lastDigestDate` | идеи, посты, версии, обложки, источники | `content-generation`, `post-editor`, `marketing-ideas`, `sources`, `mock` |
| `useAuditStore` | `entities/audit/model/store.ts` | `events` | `log(...)` | почти все фичи/view |
| `useSettingsStore` | `entities/settings/model/store.ts` | все поля `UserSettings` | `updateSettings(patch)` | `settings/*`, `mock` |
| `useBillingStore` | `entities/billing/model/store.ts` | `balance`, `operations` | — | только `mock` |

### 4.8. Матрица «стор × потребитель»

| Потребитель | Task | Project | Marketing | Audit | Settings | Billing |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| `views/home` | R/W | R | — | — | R (`userName`) | — |
| `views/summary` | R/W | R | — | W | — | — |
| `views/projects` | R | R/W | — | W | — | — |
| `views/project-detail` | R/W | R/W | — | W | — | — |
| `views/content` | — | — | R | — | — | — |
| `views/post-draft` / `post-versions` | — | — | R | — | — | — |
| `views/sources` | — | — | R/W | W | — | — |
| `views/settings` (обзор) | — | — | R (`sources`) | — | R | R |
| `views/settings/profile` | — | — | — | W | R/W | — |
| `views/settings/notifications` | — | — | — | W | R/W | — |
| `views/settings/storage` | — | — | — | W | R/W | — |
| `views/settings/ai` | — | — | — | W | R/W | — |
| `views/settings/balance` | — | — | — | — | — | R |
| `views/settings/bot-commands` | — | — | — | — | — | — |
| `views/audit` | — | — | — | R | — | — |
| `views/voice` | W (`resetVoiceDraft`) | — | — | — | — | — |
| `views/voice-review` | R/W | R | — | W | — | — |
| `views/task-form` | R/W | R | — | W | — | — |
| `features/content-generation` | — | — | R/W | W | — | — |
| `features/post-editor` | — | — | R/W | W | — | — |
| `features/voice-draft-review` | R/W | R | — | W | — | — |
| `features/voice-recording` | — (локально) | — | — | — | — | — |
| `features/marketing-ideas` | — | — | W | W | — | — |
| `features/sources` | — | — | W | W | — | — |
| `features/project-form` | — | W | — | W | — | — |
| `features/project-entries` | — | W | — | W | — | — |
| `features/task-form` | R/W | R | — | W | — | — |
| `mock/install` | W | W | W | W | W | W |

`R` — чтение селектором, `W` — вызов действия (или `setState` из mock).

---

## 5. Связь данных между сущностями

```
                        ┌────────────────────┐
                        │   useProjectStore  │
                        │ projects[]         │
                        │ entries[]  ────────┼── projectId → Project
                        └─────────┬──────────┘
                                  │ projectId (nullable)
┌────────────────────┐            ▼            ┌──────────────────────────┐
│   useTaskStore     │   Task.projectId        │ useMarketingStore        │
│ tasks[]  ──────────┼────────────────────────►│ ideas[] ── postId ──┐    │
│ voiceDraft[] ──────┼─ confirmVoiceDraft() ──►│ posts[] ◄───────────┘    │
│                    │   создаёт Task          │  └─ ideaId → Idea        │
│ voiceRecording…    │                        │ posts[].versions[]       │
└─────────┬──────────┘                        │ sources[]                │
          │ logAudit (VOICE / TASK)           └───────────┬──────────────┘
          ▼                                               │ logAudit (CONTENT)
┌────────────────────┐        ┌────────────────────┐      ▼
│  useAuditStore     │◄───────│ useSettingsStore   │  logAudit (SETTINGS/PROJECT)
│ events[]           │        │ UserSettings       │◄─── settings/* view
└────────────────────┘        └────────────────────┘

┌────────────────────┐
│  useBillingStore   │  только mock → settings/balance (read-only)
└────────────────────┘
```

**Ключевые связи (ID между сторами):**

| Связь | Поле | Кто использует | Поведение при удалении/архивации |
|---|---|---|---|
| Задача → проект | `Task.projectId` (`string \| null`) | `task-form`, `summary`, `projects` (счётчики), `project-detail` (фильтр) | Проект не удаляется, только `archived`; задачи остаются, но скрываются из выбора в формах (`!project.archived`) |
| Запись проекта → проект | `ProjectEntry.projectId` | `project-detail` | Плоский массив `entries`, фильтруется по `projectId` |
| Пост → идея | `Post.ideaId` | `post-editor` (approve/reject идеи вместе с постом) | — |
| Идея → пост | `Idea.postId` | `marketing-ideas`, `createPostFromIdea` (дедупликация), `content` | Если пост `REJECTED`, при генерации создаётся новый |
| Черновик голоса → проект | `VoiceDraftTask.projectId` | `voice-review` (валидация), `confirmVoiceDraft` | Черновик без проекта блокирует подтверждение |
| Версии поста | `Post.versions[]` | `post-draft`, `post-versions` | Только добавление, номер = `max + 1` |
| Настройки → `SettingsPage` | `UserSettings` | `settings-page` показывает сводку | `updateSettings` мержит патч |
| Аудит | `AuditEvent.category` | `views/audit` | Новые события сверху |

**Даты и время.** Ключи дней — строки `YYYY-MM-DD` в таймзоне `Europe/Moscow` (`src/shared/lib/date.ts`): `getTodayKey()`, `shiftDateKey`, `diffInDays`, `parseDateKey`, `timeToMinutes`, форматтеры `formatLongDate`, `formatDateWithWeekday`, `formatDateShort`, `formatDateTime`, `pluralizeRu`, `tasksCountLabel`. В сторах даты-метки времени (`createdAt`, `updatedAt`, `completedAt`, `discoveredAt`) — ISO-строки.

---

## 6. Фичи (сценарии) и их хуки

### 6.1. Голосовые задачи

```
voice-recording          — экран записи: таймер, пауза, волна, «Стоп»/«Отмена»
└── useVoiceRecorder()   — секунды и статус (без MediaRecorder, микрофон не используется)

voice-draft-review       — проверка черновиков, валидация, подтверждение/отмена
└── useVoiceDraftReview() — выбор, правка, предупреждения, создание задач

views/voice → useTaskStore.resetVoiceDraft; views/voice-review → useVoiceDraftReview
```

- `useVoiceRecorder()`: раз в 250 мс пересчитывает секунды от `startedAtRef` + `accumulatedMsRef` (пауза сохраняет прогресс); возвращает `{ seconds, status, isPaused, togglePause }`. `Waveform` (`ui/waveform.tsx`, `lib/waveform.ts`) — статичные 27 столбиков с CSS-анимацией, к звуку не привязаны.
- `useVoiceDraftReview()`: берёт `voiceDraft`, `voiceRecordingSeconds`, `updateVoiceDraft`, `confirmVoiceDraft` из `useTaskStore`, `projects` из `useProjectStore`, `log` из `useAuditStore`. Локально держит `editingId` (раскрытая карточка) и `playing` (декоративный плеер).
  - Валидация: `canConfirm = selectedDrafts.length > 0 && missingPositions.length === 0 && !emptyTitle`.
  - `warning` по первому условию: один выбранный без проекта → «Укажите проект задачи N…», несколько → «Укажите проекты для задач N, M…», пустое название → «У выбранных задач должно быть название.». Номера — позиция в общем списке черновиков.
  - `confirm()` → `confirmVoiceDraft()` → аудит `VOICE` «Задачи из голосовой диктовки созданы» → `router.push("/")`.
  - `cancel()` → аудит `VOICE` с `outcome: "CANCELLED"` → `router.push("/")`; черновики не очищаются.
  - `toggleSelected(id, false)` закрывает редактор, если он был открыт на этой карточке.

**Поток:**

```
Главная → DictationCta «Диктовать задачу» → /voice
VoicePage → <VoiceRecorder> (useVoiceRecorder: секунды, пауза)
    ├── onStop   → resetVoiceDraft() → router.push("/voice/review")
    └── onCancel → router.push("/")
    ↓ (демо: resetVoiceDraft кладёт seed-черновики и 24 сек записи)
useVoiceDraftReview (drafts из useTaskStore)
    ├── toggleSelected / updateDraft → updateVoiceDraft(id, patch)
    ├── confirm → confirmVoiceDraft() → Task[] в tasks + очистка voiceDraft → audit(VOICE) → / 
    └── cancel  → audit(VOICE, CANCELLED) → /
```

### 6.2. Контент: генерация публикации

```
content-generation        — создание черновика
├── useGenerateForm()     — режим, валидация, задержка 900 мс, переход
└── ui/                   — GenerateForm → GenerateModePicker, GenerateSourcesStep,
                            GenerateLinkStep, GenerateOwnStep
```

- Режимы: `"SOURCES"` (идея из подборки), `"LINK"` (ссылка), `"OWN"` (свои тезисы). Роут `/content/generate` читает `searchParams.mode` (`sources|link|own`) и передаёт `initialMode`; по умолчанию `"OWN"`.
- `availableIdeas` — идеи только со статусом `IDEA`.
- Валидация перед запуском:

| Режим | Правило | Ошибка |
|---|---|---|
| `SOURCES` | выбран `ideaId` | «Выберите идею из подборки» |
| `LINK` | `normalizeUrl(url)` только `http:`/`https:` | «Вставьте корректную ссылку, начинающуюся с https://» |
| `OWN` | `ownTitle.trim().length >= 3` и `ownNotes.trim().length >= 10` | «Укажите тему или заголовок» / «Добавьте тезисы…» |

- `setMode` очищает все ошибки, сеттеры полей — только свою. `isGenerating` блокирует повторный запуск.
- Через 900 мс (`setTimeout`): `SOURCES → createPostFromIdea`; `LINK → createPostFromOwn({ title: "Публикация по материалу с <host>", notes: comment || ..., sourceLabel: host })`; `OWN → createPostFromOwn({ title: ownTitle, notes: ownNotes })`. `hostnameOf` снимает `www.`, при ошибке даёт `"ссылка"`. Если `postId === null` — `isGenerating = false`, без перехода. Иначе `logAudit(CONTENT)` → `router.push("/content/posts/<id>")`.

### 6.3. Контент: редактор черновика

```
post-editor               — работа с готовым черновиком
└── usePostEditor(postId) — правка, ревизия, обложка, approve/reject, копирование
```

- `post = useMarketingStore(s => s.posts.find(p => p.id === postId))`. Флаги: `editable = post.status === "GENERATED"`, `approved = post.status === "APPROVED"`.
- **Ручная правка:** `startEdit()` копирует `post.text` в `draftText`; `saveText()` сохраняет непустой и отличающийся текст → `updatePostText` → версия «Ручная правка» → аудит.
- **Ревизия по замечанию:** `submitRemark()` требует ≥ 2 символов; `revise(remark)` через 700 мс → `revisePost(postId, remark)` → `revisionNotice` → аудит. Повтор во время `revising` игнорируется.
- **Обложка:** `handleRegenerateImage()` через 650 мс → `regenerateImage(postId)` (циклический выбор из `imageOptions`).
- **Утверждение:** `approvePost(postId)` (пост + идея → `APPROVED`) → аудит.
- **Отклонение:** `rejectPost(postId)` (пост + идея → `REJECTED`) → аудит `CANCELLED` → `router.push("/content")`.
- **Копирование:** `copy()` пишет `${title}\n\n${text}` в буфер; успех сбрасывается через 2 с; ошибка → `copyFailed`.
- Все обработчики проверяют `!post` и выходят без действий.

**Статусы:**

```
Idea: IDEA ──(создание поста)──> GENERATED ──(approvePost/rejectPost)──> APPROVED / REJECTED
        ├──(rejectIdea)──> REJECTED
        ├──(deferIdeaUntil)──> DEFERRED (+ deferredUntil, deferredByUser)
        └──(approvePost/rejectPost из редактора)──> APPROVED / REJECTED

Post: GENERATED ──(approvePost)──> APPROVED
                └──(rejectPost)──> REJECTED
```

### 6.4. Идеи и источники

- `features/marketing-ideas/ui/idea-actions.tsx` — действия карточки идеи: «сгенерировать пост» (`createPostFromIdea` → переход в редактор), отложить (`deferIdea`), отклонить (`rejectIdea`); каждое действие пишет аудит `CONTENT`.
- `features/sources/ui/add-source-sheet.tsx` — добавление источника (`addSource`, аудит); `views/sources` — `toggleSource`, аудит.
- `views/content` читает `ideas`, `posts`, `sources`, `lastDigestDate` и делит на табы: идеи / отложенные / публикации.

### 6.5. Задачи, проекты, настройки

- `features/task-form/ui/task-form.tsx` — создание/редактирование задачи: читает `tasks`, `projects` (для выбора проекта), вызывает `createTask` / `updateTask` / `setTaskStatus`, пишет аудит `TASK`. Используется маршрутами `/tasks/new` и `/tasks/[id]`.
- `features/project-form/ui/project-form.tsx` — `createProject` (+ аудит `PROJECT`); в `project-create`/`project-detail`.
- `features/project-entries/ui/add-entry-sheet.tsx` — `addEntry` (+ аудит `PROJECT`).
- `views/projects` — список, архивация (`setArchived`), счётчики задач по проектам из `useTaskStore`.
- `views/project-detail` — проект, его `entries`, задачи проекта (`tasks.filter(t => t.projectId === id)`), `toggleTask`.
- `views/summary` — группирует `tasks` на сегодня / завтра / просроченные (`diffInDays`), по проектам; `toggleTask` + аудит.
- `views/home` — `userName` из настроек, задачи на сегодня, топ-проекты, `toggleTask`, CTA диктовки.
- `views/settings/*` — каждая подстраница читает своё поле(я) `useSettingsStore`, меняет через `updateSettings(patch)` и пишет аудит `SETTINGS`; `settings-page` показывает сводку (профиль, напоминания, источники, баланс).
- `views/audit` — читает `events`, фильтры/подписи из `AUDIT_CATEGORY_LABELS`, `AUDIT_OUTCOME_LABELS`.

---

## 7. Демо-слой `src/mock`

- `config.ts` — `MOCK_ENABLED = true`. При `false` сторы остаются пустыми, приложение показывает empty states.
- `data/*` — seed-генераторы: `tasks.ts`, `projects.ts` (проекты + записи), `marketing.ts` (идеи, посты, источники), `audit.ts`, `settings.ts`, `billing.ts`, `voice.ts` (`createSeedVoiceDraft`, `MOCK_RECORDING_SECONDS = 24`).
- `demo/content.ts` — `buildPostText(title, summary)`, `reviseText(text, remark)`, `pickCoverImages(seed)` (обложки из `public/mock`).
- `install.ts` — `installMockData()`:
  1. Защита от повторного запуска: флаг `__aiAssistantMockInstalled` на `globalThis` + проверка `MOCK_ENABLED`.
  2. Заполняет сторы через `setState`: задачи + черновики + секунды; проекты + записи; события аудита; настройки; баланс и операции; идеи/посты/источники + `lastDigestDate`.
  3. Подменяет действия `useTaskStore.resetVoiceDraft` (пересоздаёт seed-черновики и 24 сек) и `useMarketingStore.createPostFromIdea`, `createPostFromOwn`, `revisePost` (демо-генерация текста и обложек).
- Сторы **не импортируют** `mock`: без него работают базовые реализации (без ИИ и обложек).
- Сейчас `installMockData()` вызывается один раз на уровне модуля `src/widgets/app-shell/ui/app-shell.tsx`.
- Как выключить/удалить: `MOCK_ENABLED = false` — быстро; полностью — удалить `src/mock` и `public/mock`, убрать импорт и вызов `installMockData()` в `app-shell.tsx`. Детали — `src/mock/README.md`.

---

## 8. Инварианты и граничные случаи

**Общие**
- Нет персистентности: всё in-memory, перезагрузка = сброс к seed (или пустым сторам при `MOCK_ENABLED = false`).
- Все ID генерируются `makeId(prefix)` (`shared/lib/id.ts`) — `prefix-<base36 time>-<random>`.
- Действия сторов синхронны; «асинхронность» генерации/ревизии/обложки — это `setTimeout` в фича-хуках с флагами-заглушками.

**Голос**
- Выбранный черновик без проекта или с пустым названием — подтверждение заблокировано, показывается предупреждение с номером позиции в общем списке.
- Ничего не выбрано — `canConfirm = false`; `confirmVoiceDraft()` дополнительно фильтрует по `projectId` и возвращает `0` при пустом результате.
- Черновиков нет — `InfoNote` «Черновики задач не найдены…».
- `recordingSeconds === 0` — блок аудиопревью не рендерится.
- Прямой заход на `/voice/review` в демо-режиме показывает seed-черновики (их кладёт `installMockData()` при старте; после подтверждения пересоздаются только через `resetVoiceDraft`).
- Отмена не сбрасывает черновики — очистка только в `confirmVoiceDraft()` или `resetVoiceDraft()`.

**Контент**
- Идея не найдена → `createPostFromIdea` вернёт `null` → `isGenerating = false`, без перехода и аудита.
- Пост по идее уже есть и не `REJECTED` → открывается существующий; `REJECTED` → создаётся новый.
- Некорректная ссылка / короткие тезисы → ошибки полей, генерация не стартует.
- Повторные клики блокируются `isGenerating` / `revising` / `imageBusy`; замечание < 2 символов игнорируется.
- Пустой `imageOptions` (без mock) → `regenerateImage` ничего не меняет.
- Недоступный буфер обмена → `copyFailed`, без падения.
- Нет поста в сторе → обработчики `usePostEditor` ничего не делают.

---

## 9. Куда что добавлять

| Задача | Куда смотреть |
|---|---|
| Новая страница | `src/app/<route>/page.tsx` → `src/views/<name>/ui/<name>-page.tsx` → при необходимости feature и entity |
| Новый таб/маршрут навигации | `src/shared/config/navigation.ts` (`NAV_TABS`, `isFocusedRoute`, `getBackFallback`) |
| Новые данные или вызов API | Заменить `installMockData()` загрузкой с backend и вызывать API в actions сторов `src/entities/*/model/store.ts` |
| Новая предметная операция | action в стор сущности → хук в `src/features/<name>/model/` → UI в `src/features/<name>/ui/` |
| Новое поле/статус сущности | `entities/<name>/model/types.ts` (тип + подписи) → стор → карточка/форма |
| Общие стили и токены | `src/app/globals.css` |
| Формат дат и ключей дней | `src/shared/lib/date.ts` (таймзона — `src/shared/config/app.ts`) |
| Демо-данные | `src/mock/data/*`, подмена действий — `src/mock/install.ts` |
