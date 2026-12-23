# Transcript agent

Раздел описывает **только transcript agent** — часть ассистента, которая принимает голос или текст, доводит его до финального транскрипта и сохраняет run, контекст и LLM-расходы в Supabase. Текущая реализация находится в монорепозитории `apps/web` + `apps/api`; модели назначаются через общий registry, OpenRouter отвечает только за STT (`openai/whisper-large-v3`), ClaudeHub — за LLM cleanup. Разбор задач, проекты, proposals и остальной основной агент сюда не входят — для них будут свои папки в `docs/`.

## Подпапки

| Папка | Назначение | Сейчас |
|---|---|---|
| [`plan/`](plan/) | Планы реализации по шагам | [`transcript-step-plan.md`](plan/transcript-step-plan.md) — срез 1: голос/текст → финальный транскрипт → Supabase |
| [`feature/`](feature/) | Актуальное описание реализации: устройство, контракты, модели, guard, расходы, потоки и сбои | [`feature/VoiceStep.md`](feature/VoiceStep.md) — AssistantRun → VoiceRun → ValidationRun, prompt, транзакционное сохранение и ошибки |
| [`refactoring/`](refactoring/) | Заметки и планы рефакторинга, техдолг, переносы кода | Заглушка, см. [`refactoring/README.md`](refactoring/README.md) |

## Границы

- Вход: аудио с микрофона (Whisper-совместимый STT) или готовый текст.
- Выход: финальный транскрипт после AssistantRun → VoiceRun (STT для аудио) → ValidationRun (Cleaner → Autofix → LLM Run → DiffApply). Только AssistantRun записывает один run, costs и context.
- Данные: `assistant_runs`, `assistant_context` и JSONB `assistant_costs` в Supabase; аудио не сохраняется.
- Связь с остальным приложением: HTTP API, общий каталог моделей в `apps/api/src/features/assistant/models`; основной агент читает контекст позже.
- Общая архитектура приложения — в [`../MainPlan.md`](../MainPlan.md), фронтенд — в [`../frontend/MAIN_FRONTEND_VISION.md`](../frontend/MAIN_FRONTEND_VISION.md).
