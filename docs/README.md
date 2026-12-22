# Документация проекта

Карта: что где лежит и куда класть новое.

| Путь | Что внутри | Как обновлять |
|---|---|---|
| [`MainPlan.md`](MainPlan.md) | Главный технический план всего приложения: продукт, архитектура, модули, этапы | При изменении общей архитектуры или этапов всего приложения |
| [`frontend/MAIN_FRONTEND_VISION.md`](frontend/MAIN_FRONTEND_VISION.md) | **Main Frontend Vision** — общий взгляд на весь фронтенд: маршруты, сторы, фичи, потоки | Один файл на весь фронт, не дробится по фичам и агентам |
| [`transcript-agent/`](transcript-agent/README.md) | **Только transcript agent**: AssistantRun → VoiceRun → ValidationRun → БД | Внутри — собственные подпапки (см. ниже) |
| [`Prompt/VoiceValidation.md`](Prompt/VoiceValidation.md) | Мини-промпт для LLM diff ValidationRun, вручную загружаемый в таблицу `prompts` | Обновлять вместе с контрактом JSON diff |

## Transcript agent

```text
docs/transcript-agent/
├── README.md              # границы агента и правила раздела
├── plan/                  # планы реализации по шагам
│   └── transcript-step-plan.md   # step plan 1: голос/текст → финальный транскрипт → Supabase
├── feature/               # описание фичи: сценарии, входы/выходы, ограничения
│   └── VoiceStep.md              # AssistantRun → VoiceRun → ValidationRun
└── refactoring/           # заметки и планы рефакторинга
```

## Правила

- Документы не сваливаются в один монолит: у каждого агента или крупного модуля — своя папка в `docs/`.
- Внутри папки агента — три подпапки по назначению: `plan/` (планы по шагам), `feature/` (что умеет), `refactoring/` (рефакторинг и техдолг).
- Фронтенд не дробится: `docs/frontend/MAIN_FRONTEND_VISION.md` остаётся единым общим документом.
- Переименовал или перенёс документ — обнови ссылки в этой карте и в связанных файлах.
