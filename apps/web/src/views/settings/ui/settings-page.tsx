"use client";

import { useEffect, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  Archive,
  Bell,
  ChevronRight,
  Newspaper,
  ScrollText,
  Sparkles,
  Terminal,
  Wallet,
} from "lucide-react";
import { useBillingStore } from "@/entities/billing/model/store";
import { formatUsd } from "@/entities/billing/model/types";
import { useMarketingStore } from "@/entities/marketing/model/store";
import { useSettingsStore } from "@/entities/settings/model/store";
import { revealDelay } from "@/shared/lib/motion";
import { Avatar } from "@/shared/ui/avatar";
import { CardList } from "@/shared/ui/card";
import { ListRow } from "@/shared/ui/list-row";
import { PageHeading } from "@/shared/ui/page-heading";

const subscribeNoop = () => () => {};

export function SettingsPage() {
  const isClient = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  const userName = useSettingsStore((state) => state.userName);
  const morningSummaryEnabled = useSettingsStore((state) => state.morningSummaryEnabled);
  const morningSummaryTime = useSettingsStore((state) => state.morningSummaryTime);
  const historyEnabled = useSettingsStore((state) => state.historyEnabled);
  const sources = useMarketingStore((state) => state.sources);
  const balanceUsd = useBillingStore((state) => state.balanceUsd);
  const syncBilling = useBillingStore((state) => state.syncBilling);

  useEffect(() => {
    void syncBilling();
  }, [syncBilling]);

  const enabledSources = sources.filter((source) => source.enabled).length;

  return (
    <div className="space-y-5 pb-8 pt-5">
      <PageHeading title="Настройки" />

      <Link
        href="/settings/profile"
        style={revealDelay(0)}
        className="reveal-item flex items-center gap-3 rounded-card border border-border bg-card p-4 shadow-[0_1px_2px_rgba(8,18,38,0.04),0_14px_34px_-26px_rgba(8,18,38,0.35)] outline-none transition-[background-color,transform] duration-200 hover:bg-secondary/30 active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <Avatar name={userName || "Профиль"} className="size-12 text-xl" />
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
            Профиль
          </span>
          <span className="mt-0.5 block font-display text-[17px] font-bold tracking-[-0.01em] text-foreground">
            {userName || "Без имени"}
          </span>
        </span>
        <ChevronRight className="size-4.5 shrink-0 text-muted-foreground/70" aria-hidden="true" />
      </Link>

      <section className="reveal-item space-y-2.5" style={revealDelay(1)}>
        <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
          Аккаунт
        </h2>
        <CardList>
          <ListRow
            href="/settings/balance"
            icon={<Wallet />}
            title="Баланс и расход"
            value={isClient ? formatUsd(balanceUsd) : "$0.00"}
            subtitle="на балансе"
          />
          <ListRow
            href="/settings/bot-commands"
            icon={<Terminal />}
            title="Команды бота"
            subtitle="Быстрые запросы в чате Telegram"
          />
        </CardList>
      </section>

      <section className="reveal-item space-y-2.5" style={revealDelay(2)}>
        <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
          Приложение
        </h2>
        <CardList>
          <ListRow
            href="/settings/notifications"
            icon={<Bell />}
            title="Напоминания и уведомления"
            subtitle={
              morningSummaryEnabled
                ? `Утренняя сводка в ${morningSummaryTime}`
                : "Утренняя сводка выключена"
            }
          />
          <ListRow
            href="/settings/ai"
            icon={<Sparkles />}
            title="ИИ и память"
            subtitle={historyEnabled ? "История действий сохраняется" : "История действий отключена"}
          />
          <ListRow
            href="/settings/storage"
            icon={<Archive />}
            title="Хранение и архив"
            subtitle="Архив проектов и временные файлы"
          />
          <ListRow
            href="/settings/audit"
            icon={<ScrollText />}
            title="Журнал действий"
            subtitle="Подтверждения и результаты операций"
          />
        </CardList>
      </section>

      <section className="reveal-item space-y-2.5" style={revealDelay(3)}>
        <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
          Маркетинг
        </h2>
        <CardList>
          <ListRow
            href="/content/sources"
            icon={<Newspaper />}
            title="Источники публикаций"
            subtitle={`Подключено ${enabledSources} из ${sources.length}`}
          />
        </CardList>
      </section>

      <p className="pt-1 text-center text-[12px] text-muted-foreground">
        AI-ассистент · версия 0.1 · MVP
      </p>
    </div>
  );
}
