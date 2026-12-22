---

**Дата:** 22.12.2026
**Теги:** #features #контент #публикации

---

# Контент: генерация публикации и редактор черновика

## 1. Зачем

Фича закрывает два шага работы с публикацией:

1. **Создание черновика** из одного из трёх источников: идея из подборки, ссылка на материал или собственные тезисы. На выходе — `Post` со статусом `GENERATED`, первой версией текста и подобранной обложкой.
2. **Доработка черновика** на экране `/content/posts/[id]`: ручная правка текста, запрос новой версии по замечанию, перегенерация обложки, утверждение или отклонение. Каждое изменение текста добавляет запись в `post.versions`.

ИИ-генерация имитируется демо-слоем: `installMockData()` подменяет `createPostFromIdea`, `createPostFromOwn` и `revisePost` в `useMarketingStore`, используя `buildPostText`, `reviseText`, `pickCoverImages` из `src/mock/demo/content.ts`.

## 2. Где/что уже было

- `useMarketingStore` (`src/entities/marketing/model/store.ts`) — `ideas`, `posts`, `sources` и действия над ними. Базовые версии `createPostFromIdea` / `createPostFromOwn` / `revisePost` работают без ИИ (текст = `idea.summary` или `notes`, без обложек); в демо-режиме они заменяются.
- Типы (`src/entities/marketing/model/types.ts`): `IdeaStatus = "IDEA" | "DEFERRED" | "GENERATED" | "APPROVED" | "REJECTED"`, `PostStatus = "GENERATED" | "APPROVED" | "REJECTED"`, `Post`, `PostVersion`.
- `useAuditStore.log` — события категории `CONTENT`.
- Роут `/content/generate` (`src/app/content/generate/page.tsx`) читает `searchParams.mode` (`sources` / `link` / `own`) и передаёт `initialMode` во view; по умолчанию хук берёт `"OWN"`.
- UI-кит (`Button`, `Field`, `OptionCard`, `PageHeading`, `StickyBar` и т. д.).

## 3. Архитектура

```
content-generation                — создание черновика
├── useGenerateForm()             — режим, валидация, задержка генерации, переход
└── ui/                           — GenerateForm → GenerateModePicker, GenerateSourcesStep,
                                    GenerateLinkStep, GenerateOwnStep

post-editor                       — работа с готовым черновиком
├── usePostEditor(postId)         — правка, ревизия, обложка, approve/reject, копирование
└── ui/                           — PostEditor → PostTextCard, PostRevisionCard,
                                    PostCoverCard, PostActions

entities/marketing                — идеи, посты, версии, источники (Zustand)
```

|Модуль / функция|Ответственность|Принимает → возвращает|Взаимодействия|
|---|---|---|---|
|`useGenerateForm(initialMode?)`|Режим, поля, ошибки, запуск генерации|`GenerateMode` → состояние и `handleGenerate`|`createPostFromIdea`, `createPostFromOwn`, `logAudit`, `router`|
|`usePostEditor(postId)`|Все действия экрана черновика|`postId` → `post`, флаги и обработчики|`revisePost`, `updatePostText`, `regenerateImage`, `approvePost`, `rejectPost`, `logAudit`, `router`|
|`createPostFromIdea(ideaId)`|Черновик по идее|`ideaId` → `postId \| null`|обновляет `ideas` (статус `GENERATED`, `postId`)|
|`createPostFromOwn(input)`|Черновик по ссылке/своим тезисам|`OwnMaterialInput` → `postId`|добавляет `Post` в `posts`|
|`revisePost(postId, remark)`|Новая версия текста|`postId`, текст замечания → `void`|обновляет `post.text` и `versions`|

## 4. Реализация

### Создание черновика — `useGenerateForm`

Режимы: `"SOURCES"` (идея из подборки), `"LINK"` (ссылка), `"OWN"` (свои материалы). `availableIdeas` — только идеи со статусом `IDEA`. Каждый режим валидируется по-своему перед запуском:

|Режим|Правило|Ошибка|
|---|---|---|
|`SOURCES`|выбран `ideaId`|«Выберите идею из подборки»|
|`LINK`|`normalizeUrl(url)` принимает только `http:`/`https:`|«Вставьте корректную ссылку, начинающуюся с https://»|
|`OWN`|`ownTitle.trim().length >= 3` и `ownNotes.trim().length >= 10`|«Укажите тему или заголовок» / «Добавьте тезисы…»|

`setMode` и сеттеры полей очищают ошибки (сеттер — только свою). Повторный запуск во время ожидания игнорируется флагом `isGenerating`.

```ts
// src/features/content-generation/model/use-generate-form.ts
setIsGenerating(true);
const currentIdea = availableIdeas.find((idea) => idea.id === ideaId);
window.setTimeout(() => {
  let postId: string | null = null;
  if (mode === "SOURCES" && ideaId) {
    postId = createPostFromIdea(ideaId);
  } else if (mode === "LINK") {
    const hostname = hostnameOf(url);
    postId = createPostFromOwn({
      title: `Публикация по материалу с ${hostname}`,
      notes: comment.trim() || `Материал с ${hostname} берём за основу для публикации.`,
      sourceLabel: hostname,
    });
  } else {
    postId = createPostFromOwn({ title: ownTitle, notes: ownNotes });
  }
  if (!postId) { setIsGenerating(false); return; }
  logAudit({ category: "CONTENT", title: "Запущена генерация публикации", detail });
  router.push(`/content/posts/${postId}`);
}, 900);
```

`hostnameOf` снимает `www.` и при неразбираемом URL отдаёт `"ссылка"`. Задержка 900 мс — имитация генерации; флаг `isGenerating` показывает состояние загрузки в форме.

`createPostFromIdea` в сторе сначала проверяет `idea.postId`: если пост уже есть и он не `REJECTED`, возвращается его `id` (новый не создаётся). Иначе создаётся `Post` (`status: "GENERATED"`, `versions: [v1]`), идея переводится в `GENERATED` с ссылкой на пост. В демо-переопределении текст — `buildPostText(idea.title, idea.summary)`, обложки — `pickCoverImages(...)`, `imageUrl = imageOptions[0]`.

`createPostFromOwn` создаёт `Post` из `title`/`notes`, `sourceLabel` по умолчанию `"Свои материалы"`; демо-версия так же заполняет текст и `imageOptions`.

### Редактор — `usePostEditor(postId)`

Пост читается селектором из стора; флаги: `editable = post.status === "GENERATED"`, `approved = post.status === "APPROVED"`.

- **Ручная правка:** `startEdit()` копирует `post.text` в `draftText`; `saveText()` сохраняет только непустой и отличающийся текст → `updatePostText(postId, text)` добавляет версию с `note: "Ручная правка"` и пишет аудит.
- **Ревизия по замечанию:** `submitRemark()` требует минимум 2 символа; `revise(value)` через 700 мс вызывает `revisePost(postId, value)`, ставит `revisionNotice` и пишет аудит. Повторный вызов во время `revising` игнорируется. В демо-версии `revisePost` меняет `post.text` (через `reviseText`) и добавляет версию с номером `max(version) + 1` и `note = remark`.
- **Обложка:** `handleRegenerateImage()` через 650 мс вызывает `regenerateImage(postId)`: `imageVersion + 1`, следующая картинка выбирается по кругу `imageOptions[nextVersion % imageOptions.length]`. Если `imageOptions` пуст — пост не меняется.
- **Утверждение:** `approvePost(postId)` ставит посту и связанной идее (`post.ideaId`) статус `APPROVED`.
- **Отклонение:** `rejectPost(postId)` ставит `REJECTED` посту и идее; хук пишет аудит с `outcome: "CANCELLED"` и делает `router.push("/content")`.
- **Копирование:** `copy()` пишет в буфер `${title}\n\n${text}`; успех сбрасывается через 2 с, ошибка буфера выставляет `copyFailed`.

## 5. Поток данных

**Генерация**

```
/content/generate?mode=... → ContentGeneratePage → useGenerateForm()
    ↓ handleGenerate(): валидация по режиму (ошибки → стоп)
    ↓ setTimeout 900 мс
    ├── SOURCES → createPostFromIdea(ideaId)   (идея → GENERATED, postId)
    ├── LINK    → createPostFromOwn(...)       (sourceLabel = hostname)
    └── OWN     → createPostFromOwn(...)
    ↓ postId === null → isGenerating = false, стоп
logAudit(CONTENT) → router.push(`/content/posts/${postId}`)
```

**Жизненный цикл статусов**

```
Idea: IDEA ──(создание поста)──> GENERATED ──(approvePost / rejectPost)──> APPROVED / REJECTED
                 │
                 └──(rejectIdea)──> REJECTED
                 └──(deferIdeaUntil)──> DEFERRED (+ deferredUntil, deferredByUser)

Post: GENERATED ──(approvePost)──> APPROVED
                └──(rejectPost)──> REJECTED
```

**Редактор**

```
PostEditor(postId) → usePostEditor(postId)
    ├── saveText      → updatePostText      → +версия "Ручная правка" → audit
    ├── revise(remark) (700 мс) → revisePost → post.text + новая версия → audit
    ├── regenerateImage (650 мс) → regenerateImage → следующая обложка → audit
    ├── approve       → approvePost (post + idea = APPROVED) → audit
    └── reject        → rejectPost (post + idea = REJECTED) → audit(CANCELLED) → /content
```

## 6. Граничные случаи

- **Идея не найдена:** `createPostFromIdea` возвращает `null` → `handleGenerate` сбрасывает `isGenerating` без перехода и события аудита.
- **Пост по идее уже существует:** если он не `REJECTED`, открывается существующий; если `REJECTED` — создаётся новый.
- **Некорректная ссылка:** не `http(s)` или не парсится `URL` → ошибка поля, генерация не стартует.
- **Слишком короткие тезисы:** название < 3 символов или тезисы < 10 символов → ошибки обоих полей, запуск только если оба валидны.
- **Повторные клики:** `isGenerating`, `revising`, `imageBusy` блокируют параллельные вызовы; `submitRemark` игнорирует замечание короче 2 символов.
- **Пустой список обложек** (например, без mock-переопределения): `regenerateImage` оставляет пост без изменений.
- **Недоступный буфер обмена:** `copy()` не падает, а выставляет `copyFailed`.
- **Нет поста в сторе:** обработчики `usePostEditor` проверяют `!post` и завершаются без действий.
- **Все данные in-memory:** `posts`, `ideas`, `versions` не сохраняются между перезагрузками и пересоздаются из `src/mock/data/marketing.ts`.
