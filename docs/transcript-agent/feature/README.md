# Transcript agent — feature

Описание реализованных возможностей transcript agent: устройство, контракты, потоки данных и поведение при сбоях.

| Документ | Что описывает |
|---|---|
| [`VoiceStep.md`](VoiceStep.md) | Архитектура AssistantRun → VoiceRun → ValidationRun, контракты этапов, prompt, persistence и ошибки (состояние до V2 в части persistence и costs) |
| [`VoiceStepV2.md`](VoiceStepV2.md) | VoiceStep V2: инкрементальный прогресс AssistantRun, costs в `assistant_runs`, ретраи записей в БД, fallback LLM и STT |

Первоначальный пошаговый план сохранён как историческая спецификация: [`../plan/transcript-step-plan.md`](../plan/transcript-step-plan.md). Текущая реализация и её контракты описаны выше.
