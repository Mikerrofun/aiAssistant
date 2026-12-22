---

**Дата:** 22.12.2026
**Теги:** #features #голос #задачи

---

# Голосовые задачи: запись → проверка черновиков → задачи

## 1. Зачем

Пользователь надиктовывает задачи голосом, видит их разобранными по черновикам (название, проект, срок, приоритет), снимает лишние отметки, правит поля и подтверждает — после чего выбранные черновики становятся обычными задачами в `useTaskStore`.

Реального доступа к микрофону и распознавания речи в текущей реализации нет: экран записи ведёт только таймер, а содержимое черновиков в демо-режиме подставляет `src/mock`.

## 2. Где/что уже было

- `useTaskStore` (`src/entities/task/model/store.ts`) — основной массив задач и CRUD-действия; для фичи в него добавлены поля `voiceDraft: VoiceDraftTask[]`, `voiceRecordingSeconds: number` и действия `resetVoiceDraft`, `updateVoiceDraft`, `confirmVoiceDraft`.
- `useProjectStore` — список проектов; для выбора проекта в черновике берутся только неархивные (`!project.archived`).
- `useAuditStore.log` — журнал действий, категория `VOICE`.
- `src/shared/lib/date.ts` (`pluralizeRu`, `tasksCountLabel`) и UI-кит (`PageHeading`, `StickyBar`, `InfoNote`, `Button`, `Input`, `Select`).
- `src/mock/install.ts` переопределяет `resetVoiceDraft` и заполняет `voiceDraft`/`voiceRecordingSeconds` демо-данными из `src/mock/data/voice.ts`.

## 3. Архитектура

```
voice-recording            — экран записи: таймер, пауза, волна, кнопки «Стоп»/«Отмена»
└── useVoiceRecorder()     — секунды и статус записи (без MediaRecorder)

voice-draft-review         — проверка черновиков, валидация, подтверждение/отмена
└── useVoiceDraftReview()  — выбор, правка, расчёт предупреждений, создание задач

entities/task              — хранилище черновиков и задач (Zustand)
mock                       — демо-черновики и подмена resetVoiceDraft
```

|Модуль / функция|Ответственность|Принимает → возвращает|Взаимодействия|
|---|---|---|---|
|`useVoiceRecorder`|Таймер записи с паузой|— → `{ seconds, status, isPaused, togglePause }`|только локальное состояние|
|`VoicePage` / `VoiceRecorder`|Старт/стоп/отмена записи|`onStop`, `onCancel`|`resetVoiceDraft`, `router.push`|
|`useVoiceDraftReview`|Проверка и подтверждение черновиков|— → черновики, проекты, флаги, действия|`useTaskStore`, `useProjectStore`, `useAuditStore`|
|`confirmVoiceDraft`|Создаёт задачи из выбранных черновиков|— → `number` (создано)|мутирует `tasks`, очищает `voiceDraft`|

## 4. Реализация

### Запись

`useVoiceRecorder()` считает только прошедшее время: раз в 250 мс пересчитывает секунды от `startedAtRef` + накопленное `accumulatedMsRef`, поэтому пауза сохраняет прогресс. `togglePause()` переключает `status` между `"recording"` и `"paused"`. Волна (`Waveform`, `lib/waveform.ts`) — статичный набор из 27 столбиков с CSS-анимацией; к звуку она не привязана.

```tsx
// src/features/voice-recording/ui/voice-recorder.tsx
export function VoiceRecorder({ onStop, onCancel }: { onStop: () => void; onCancel: () => void }) {
  const { seconds, isPaused, togglePause } = useVoiceRecorder();
  return (
    <div className="space-y-4">
      <RecorderCard seconds={seconds} paused={isPaused} onTogglePause={togglePause} />
      <RecorderControls onStop={onStop} onCancel={onCancel} />
    </div>
  );
}
```

`VoicePage` передаёт: `onStop` — `resetVoiceDraft()` и переход на `/voice/review`; `onCancel` — возврат на `/`.

### Черновики в сторе

`VoiceDraftTask` = `{ id, selected, title, projectId: string | null, dueDate, dueTime?, priority }`.

```ts
// src/entities/task/model/store.ts
confirmVoiceDraft: () => {
  const selected = get().voiceDraft.filter((draft) => draft.selected && draft.projectId);
  if (selected.length === 0) return 0;
  const created: Task[] = selected.map((draft) => ({
    id: makeId("task"),
    title: draft.title.trim(),
    description: "",
    projectId: draft.projectId,
    dueDate: draft.dueDate,
    dueTime: draft.dueTime || null,
    dateApproximate: false,
    priority: draft.priority,
    status: "IN_PROGRESS",
    reminder: "DAY_BEFORE",
    reminderTime: null,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
  }));
  set((state) => ({ tasks: [...created, ...state.tasks], voiceDraft: [], voiceRecordingSeconds: 0 }));
  return created.length;
}
```

Действие атомарно: создаёт задачи со статусом `IN_PROGRESS` и напоминанием `DAY_BEFORE`, добавляет их в начало списка, очищает черновики и длительность записи, возвращает число созданных задач.

`resetVoiceDraft` в базовом сторе просто обнуляет черновики. Демо-версия (`installMockData`) подменяет его: заполняет `voiceDraft` двумя seed-черновиками (у второго `projectId: null`) и `voiceRecordingSeconds = 24`.

### Проверка и подтверждение

```ts
// src/features/voice-draft-review/model/use-voice-draft-review.ts
const selectedDrafts = useMemo(() => drafts.filter((draft) => draft.selected), [drafts]);
const missingPositions = useMemo(
  () =>
    drafts
      .map((draft, index) => (draft.selected && !draft.projectId ? index + 1 : null))
      .filter((value): value is number => value !== null),
  [drafts],
);
const emptyTitle = useMemo(
  () => selectedDrafts.some((draft) => !draft.title.trim()),
  [selectedDrafts],
);
const canConfirm = selectedDrafts.length > 0 && missingPositions.length === 0 && !emptyTitle;
```

`useVoiceDraftReview` держит только локальный `editingId` (какая карточка раскрыта для правки) и `playing` (декоративный плеер аудиопревью). Правка полей идёт через `updateVoiceDraft(id, patch)`; в `DraftTaskEditor` доступны название, проект, дата, время и приоритет.

- `warning` формируется по первому подходящему условию: один выбранный черновик без проекта → «Укажите проект задачи N…», несколько → «Укажите проекты для задач N, M…», иначе пустое название у выбранного → «У выбранных задач должно быть название.».
- `toggleSelected(id, false)` снимает отметку и заодно закрывает редактор, если он был открыт на этой карточке.
- `confirm()` вызывает `confirmVoiceDraft()`, пишет в аудит событие `VOICE` «Задачи из голосовой диктовки созданы» с числом задач и делает `router.push("/")`.
- `cancel()` только пишет событие `VOICE` с `outcome: "CANCELLED"` и возвращает на `/`; черновики при этом не очищаются.

## 5. Поток данных

```
Главная → DictationCta ("Диктовать задачу") → /voice
    ↓
VoicePage → <VoiceRecorder>          (useVoiceRecorder: секунды, пауза)
    ├── onStop  → resetVoiceDraft() → router.push("/voice/review")
    └── onCancel → router.push("/")
    ↓ (демо: resetVoiceDraft кладёт seed-черновики и 24 сек записи)
useVoiceDraftReview(drafts из useTaskStore)
    ├── toggleSelected / updateDraft → updateVoiceDraft(id, patch)
    ├── confirm → confirmVoiceDraft() → Task[] в tasks + очистка voiceDraft
    │         → logAudit(VOICE) → router.push("/")
    └── cancel  → logAudit(VOICE, CANCELLED) → router.push("/")
```

## 6. Граничные случаи

- **Выбран черновик без проекта** — подтверждение заблокировано (`canConfirm = false`), показывается предупреждение с номером позиции; номер считается по индексу в общем списке, а не среди выбранных.
- **Пустое название у выбранного черновика** — та же блокировка и предупреждение.
- **Ничего не выбрано** — `canConfirm = false`; `confirmVoiceDraft()` дополнительно отфильтровывает черновики без `projectId` и при пустом результате возвращает `0`.
- **Черновиков нет** — вместо списка выводится `InfoNote` «Черновики задач не найдены…».
- **`recordingSeconds === 0`** — блок аудиопревью не рендерится.
- **Прямой заход на `/voice/review`** — в демо-режиме показываются seed-черновики, потому что `installMockData()` заполняет `voiceDraft` при старте приложения; после подтверждения или нового `resetVoiceDraft` они пересоздаются.
- **Отмена не сбрасывает черновики**, очистка происходит только в `confirmVoiceDraft()` или `resetVoiceDraft()`.
