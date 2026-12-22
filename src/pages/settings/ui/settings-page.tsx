"use client";

import Link from "next/link";
import {
  Archive,
  Bell,
  ChevronRight,
  Newspaper,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Wallet,
} from "lucide-react";
import { useMarketingStore } from "@/entities/marketing/model/store";
import { useSettingsStore } from "@/entities/settings/model/store";
import { Avatar } from "@/shared/ui/avatar";
import { CardList } from "@/shared/ui/card";
import { ListRow } from "@/shared/ui/list-row";
import { PageHeading } from "@/shared/ui/page-heading";

export function SettingsPage() {
  const userName = useSettingsStore((state) => state.userName);
  const morningSummaryEnabled = useSettingsStore((state) => state.morningSummaryEnabled);
  const morningSummaryTime = useSettingsStore((state) => state.morningSummaryTime);
  const historyEnabled = useSettingsStore((state) => state.historyEnabled);
  const sources = useMarketingStore((state) => state.sources);

  const enabledSources = sources.filter((source) => source.enabled).length;

  return (
    <div className="space-y-5 pb-6 pt-5">
      <PageHeading title="Настройки" />

      <Link
        href="/settings/profile"
        className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] outline-none transition-colors hover:bg-secondary/30 focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <Avatar name={userName} className="size-12 text-xl" />
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
            Профиль
          </span>
          <span className="mt-0.5 block font-display text-[17px] font-bold tracking-[-0.01em] text-foreground">
            {userName}
          </span>
        </span>
        <ChevronRight className="size-4.5 shrink-0 text-muted-foreground/70" aria-hidden="true" />
      </Link>

      <section className="space-y-2">
        <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
          Аккаунт
        </h2>
        <CardList>
          <ListRow
            href="/settings/balance"
            icon={<Wallet />}
            title="Баланс и расход"
            value="430 ₽"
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

      <section className="space-y-2">
        <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
          Приложение
        </h2>
        <CardList>
          <ListRow
            href="/settings/general"
            icon={<SlidersHorizontal />}
            title="Общие"
            subtitle="Часовой пояс: Europe/Moscow"
          />
          <ListRow
            href="/settings/notifications"
            icon={<Bell />}
            title="Уведомления и расписания"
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

      <section className="space-y-2">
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
