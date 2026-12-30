# Отчёт live dry-run: Task Create + Reminder

- **NOW:** `2026-12-30T09:00:00.000Z` (`2026-12-30 12:00 Europe/Moscow`)
- **Кейсов:** 1
- **Запись в БД:** отключена (имитация `confirm()`)

## [PASS] R02 — Относительный сдвиг от текущего момента (CUSTOM: через 2 часа)
- **Время / стоимость:** 2743 мс / `$0.000145` (validation `$0.000003`, router `$0.000047`, taskCreate `$0.000096`)
- **Вход:** Напомни через 2 часа оплатить счёт подрядчику по ремонту
- **После ValidationRun:** Напомни через 2 часа оплатить счёт подрядчику по ремонту
- **Router:** `intent=task.create`, `projectId=9a436f35-0748-4a2e-a0c2-2e649406ca5b`
- **Черновик задачи:** `status=PENDING`, `title="Оплатить счёт подрядчику по ремонту"`, `due=2026-12-30 `
- **Черновик reminder (`pending_actions.payload`):** `{"kind":"CUSTOM","remindAt":"2026-12-30T14:00:00+03:00","remindTime":"14:00","isApproximate":false}`
- **Имитация `confirm()` → `reminders`:** 1 строка → kind=CUSTOM, remindAt=2026-12-30 14:00 Europe/Moscow (2026-12-30T11:00:00.000Z), isApproximate=false

---
**Итого:** 1/1 PASS | **Суммарная стоимость:** `$0.000145`