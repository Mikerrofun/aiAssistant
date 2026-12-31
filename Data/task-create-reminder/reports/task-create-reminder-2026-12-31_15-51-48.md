# Отчёт live dry-run: Task Create + Reminder

- **NOW:** `2026-12-30T09:00:00.000Z` (`2026-12-30 12:00 Europe/Moscow`)
- **Кейсов:** 10
- **Запись в БД:** отключена (имитация `confirm()`)

## [PASS] R01 — Точное время напоминания в день задачи (CUSTOM)
- **Время / стоимость:** 14485 мс / `$0.000854` (validation `$0.000139`, router `$0.000215`, taskCreate `$0.000500`)
- **Вход:** Завтра в 15:00 созвон с клиентом ЭДАС, напомни мне в 13:00
- **После ValidationRun:** Завтра в 15:00 созвон с клиентом ЭДАС, напомни мне в 13:00
- **Router:** `intent=task.create`, `projectId=3958a432-7b01-49b5-955c-6447be9f0001`
- **Черновик задачи:** `status=PENDING`, `title="Созвон с клиентом ЭДАС"`, `due=2026-12-31 15:00`
- **Черновик reminder (`pending_actions.payload`):** `{"kind":"CUSTOM","remindAt":"2026-12-31T13:00:00+03:00","remindTime":"13:00","isApproximate":false}`
- **Имитация `confirm()` → `reminders`:** 1 строка → kind=CUSTOM, remindAt=2026-12-31 13:00 Europe/Moscow (2026-12-31T10:00:00.000Z), isApproximate=false

## [PASS] R02 — Относительный сдвиг от текущего момента (CUSTOM: через 2 часа)
- **Время / стоимость:** 15172 мс / `$0.000146` (validation `$0.000014`, router `$0.000064`, taskCreate `$0.000069`)
- **Вход:** Напомни через 2 часа оплатить счёт подрядчику по ремонту
- **После ValidationRun:** Напомни через 2 часа оплатить счёт подрядчику по ремонту
- **Router:** `intent=task.create`, `projectId=9a436f35-0748-4a2e-a0c2-2e649406ca5b`
- **Черновик задачи:** `status=PENDING`, `title="Оплатить счёт подрядчику по ремонту"`, `due=2026-12-30 14:00`
- **Черновик reminder (`pending_actions.payload`):** `{"kind":"CUSTOM","remindAt":"2026-12-30T14:00:00+03:00","remindTime":"14:00","isApproximate":false}`
- **Имитация `confirm()` → `reminders`:** 1 строка → kind=CUSTOM, remindAt=2026-12-30 14:00 Europe/Moscow (2026-12-30T11:00:00.000Z), isApproximate=false

## [PASS] R03 — Сегодня + DAY_BEFORE (fallback за 2 часа, время в будущем)
- **Время / стоимость:** 14706 мс / `$0.000149` (validation `$0.000014`, router `$0.000059`, taskCreate `$0.000077`)
- **Вход:** Сегодня в 18:00 встреча по ДвиЗЗ, напомни за день до срока
- **После ValidationRun:** Сегодня в 18:00 встреча по ДвиЗЗ, напомни за день до срока
- **Router:** `intent=task.create`, `projectId=29a30f3f-51af-4190-9694-b84b9e4851e5`
- **Черновик задачи:** `status=PENDING`, `title="Встреча по ДвиЗЗ"`, `due=2026-12-30 18:00`
- **Черновик reminder (`pending_actions.payload`):** `{"kind":"DAY_BEFORE","remindAt":null,"remindTime":null,"isApproximate":false}`
- **Имитация `confirm()` → `reminders`:** 1 строка → kind=DAY_BEFORE, remindAt=2026-12-30 16:00 Europe/Moscow (2026-12-30T13:00:00.000Z), isApproximate=false

## [PASS] R04 — Сегодня + DAY_BEFORE (fallback -2 ч уже в прошлом -> пропуск)
- **Время / стоимость:** 14918 мс / `$0.000121` (validation `$0.000014`, router `$0.000061`, taskCreate `$0.000046`)
- **Вход:** Сегодня в 13:00 отправить правки юристу по ДвиЗЗ, напомни за день до срока
- **После ValidationRun:** Сегодня в 13:00 отправить правки юристу по ДвиЗЗ, напомни за день до срока
- **Router:** `intent=task.create`, `projectId=29a30f3f-51af-4190-9694-b84b9e4851e5`
- **Черновик задачи:** `status=PENDING`, `title="Отправить правки юристу по ДвиЗЗ"`, `due=2026-12-30 13:00`
- **Черновик reminder (`pending_actions.payload`):** `{"kind":"DAY_BEFORE","remindAt":null,"remindTime":null,"isApproximate":false}`
- **Имитация `confirm()` → `reminders`:** 0 строк (отфильтровано computeRemindAt: прошлое или нет dueTime для fallback)

## [PASS] R05 — Сегодня + DAY_BEFORE без dueTime (fallback невозможен -> пропуск)
- **Время / стоимость:** 14157 мс / `$0.000117` (validation `$0.000014`, router `$0.000058`, taskCreate `$0.000046`)
- **Вход:** Сегодня купить плитку для ремонта, напомни за день
- **После ValidationRun:** Сегодня купить плитку для ремонта, напомни за день
- **Router:** `intent=task.create`, `projectId=9a436f35-0748-4a2e-a0c2-2e649406ca5b`
- **Черновик задачи:** `status=PENDING`, `title="Купить плитку для ремонта"`, `due=2026-12-30 `
- **Черновик reminder (`pending_actions.payload`):** `{"kind":"DAY_BEFORE","remindAt":null,"remindTime":null,"isApproximate":false}`
- **Имитация `confirm()` → `reminders`:** 0 строк (отфильтровано computeRemindAt: прошлое или нет dueTime для fallback)

## [PASS] R06 — Будущая дата + DAY_BEFORE без точного времени (дефолт 09:00 + approx)
- **Время / стоимость:** 27477 мс / `$0.000172` (validation `$0.000042`, router `$0.000058`, taskCreate `$0.000072`)
- **Вход:** 3 января оплатить налоги по Extract, напомни за день до срока
- **После ValidationRun:** 3 января оплатить налоги по Экстракт, напомни за день до срока
- **Router:** `intent=task.create`, `projectId=3958a432-7b01-49b5-955c-6447be9f80d2`
- **Черновик задачи:** `status=PENDING`, `title="Оплатить налоги по Extract"`, `due=2027-01-03 `
- **Черновик reminder (`pending_actions.payload`):** `{"kind":"DAY_BEFORE","remindAt":null,"remindTime":null,"isApproximate":false}`
- **Имитация `confirm()` → `reminders`:** 1 строка → kind=DAY_BEFORE, remindAt=2027-01-02 09:00 Europe/Moscow (2027-01-02T06:00:00.000Z), isApproximate=true

## [PASS] R07 — В день задачи с приблизительным временем (ON_DUE_DATE + approx)
- **Время / стоимость:** 14333 мс / `$0.000134` (validation `$0.000014`, router `$0.000060`, taskCreate `$0.000060`)
- **Вход:** В пятницу созвониться с дизайнером по Extract, напомни ближе к утру в этот день
- **После ValidationRun:** В пятницу созвониться с дизайнером по Extract, напомни ближе к утру в этот день
- **Router:** `intent=task.create`, `projectId=3958a432-7b01-49b5-955c-6447be9f80d2`
- **Черновик задачи:** `status=PENDING`, `title="Созвониться с дизайнером по Extract"`, `due=2027-01-01 `
- **Черновик reminder (`pending_actions.payload`):** `{"kind":"ON_DUE_DATE","remindAt":null,"remindTime":null,"isApproximate":true}`
- **Имитация `confirm()` → `reminders`:** 1 строка → kind=ON_DUE_DATE, remindAt=2027-01-01 09:00 Europe/Moscow (2027-01-01T06:00:00.000Z), isApproximate=true

## [PASS] R08 — Другая дата напоминания, отличная от dueDate (CUSTOM)
- **Время / стоимость:** 15202 мс / `$0.000145` (validation `$0.000014`, router `$0.000060`, taskCreate `$0.000071`)
- **Вход:** Сдать отчёт по STRATECO 10 января, но напомни мне 7 января в 10:30
- **После ValidationRun:** Сдать отчёт по STRATECO 10 января, но напомни мне 7 января в 10:30
- **Router:** `intent=task.create`, `projectId=8c7a6a67-af1a-47d0-88a3-21873977eb66`
- **Черновик задачи:** `status=PENDING`, `title="Сдать отчёт по STRATECO"`, `due=2027-01-10 `
- **Черновик reminder (`pending_actions.payload`):** `{"kind":"CUSTOM","remindAt":"2027-01-07T10:30:00+03:00","remindTime":"10:30","isApproximate":false}`
- **Имитация `confirm()` → `reminders`:** 1 строка → kind=CUSTOM, remindAt=2027-01-07 10:30 Europe/Moscow (2027-01-07T07:30:00.000Z), isApproximate=false

## [PASS] R09 — Контрольный кейс: напоминание не упомянуто (с временем задачи)
- **Время / стоимость:** 15362 мс / `$0.000115` (validation `$0.000014`, router `$0.000061`, taskCreate `$0.000040`)
- **Вход:** Завтра в 16:00 проверить медиаплан ЭДАС
- **После ValidationRun:** Завтра в 16:00 проверить медиаплан ЭДАС
- **Router:** `intent=task.create`, `projectId=3958a432-7b01-49b5-955c-6447be9f0001`
- **Черновик задачи:** `status=PENDING`, `title="Проверить медиаплан ЭДАС"`, `due=2026-12-31 16:00`
- **Черновик reminder (`pending_actions.payload`):** `null`
- **Имитация `confirm()` → `reminders`:** 0 строк (reminder=null)

## [PASS] R10 — Контрольный кейс: напоминание не упомянуто (без времени задачи)
- **Время / стоимость:** 15142 мс / `$0.000105` (validation `$0.000013`, router `$0.000058`, taskCreate `$0.000034`)
- **Вход:** В понедельник отправить договор в АНО
- **После ValidationRun:** В понедельник отправить договор в АНО
- **Router:** `intent=task.create`, `projectId=29a30f3f-51af-4190-9694-b84b9e4851e5`
- **Черновик задачи:** `status=PENDING`, `title="Отправить договор в АНО"`, `due=2027-01-04 `
- **Черновик reminder (`pending_actions.payload`):** `null`
- **Имитация `confirm()` → `reminders`:** 0 строк (reminder=null)

---
**Итого:** 10/10 PASS | **Суммарная стоимость:** `$0.002060`