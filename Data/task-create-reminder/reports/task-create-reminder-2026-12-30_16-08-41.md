# Отчёт live dry-run: Task Create + Reminder

- **NOW:** `2026-12-30T09:00:00.000Z` (`2026-12-30 12:00 Europe/Moscow`)
- **Кейсов:** 1
- **Запись в БД:** отключена (имитация `confirm()`)

## [WARN] R02 — Относительный сдвиг от текущего момента (CUSTOM: через 2 часа)
- **Время / стоимость:** 3711 мс / `$0.000243` (validation `$0.000003`, router `$0.000047`, taskCreate `$0.000194`)
- **Вход:** Напомни через 2 часа оплатить счёт подрядчику по ремонту
- **После ValidationRun:** Напомни через 2 часа оплатить счёт подрядчику по ремонту
- **Router:** `intent=task.create`, `projectId=9a436f35-0748-4a2e-a0c2-2e649406ca5b`
- **Черновик задачи:** `status=PENDING`, `title="Оплатить счёт подрядчику по ремонту"`, `due=2026-12-30 `
- **Черновик reminder (`pending_actions.payload`):** `{"kind":"CUSTOM","remindAt":"2026-12-30T13:00:00+03:00","remindTime":"13:00","isApproximate":false}`
- **Имитация `confirm()` → `reminders`:** 1 строка → kind=CUSTOM, remindAt=2026-12-30 13:00 Europe/Moscow (2026-12-30T10:00:00.000Z), isApproximate=false
- **Расхождения:** remindAt (Europe/Moscow): ожидали 2026-12-30 14:00, получили 2026-12-30 13:00

---
**Итого:** 0/1 PASS | **Суммарная стоимость:** `$0.000243`