"use client";

import { useState, type ReactNode } from "react";
import { Globe, MessageSquare, Plus, Send } from "lucide-react";
import { useMarketingStore } from "@/entities/marketing/model/store";
import { SOURCE_KIND_LABELS, type SourceChannelKind } from "@/entities/marketing/model/types";
import { useAuditStore } from "@/entities/audit/model/store";
import { AddSourceSheet } from "@/features/sources/ui/add-source-sheet";
import { revealDelay } from "@/shared/lib/motion";
import { Button } from "@/shared/ui/button";
import { CardList } from "@/shared/ui/card";
import { IconTile, type IconTileTone } from "@/shared/ui/icon-tile";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";
import { Switch } from "@/shared/ui/switch";

const KIND_ORDER: SourceChannelKind[] = ["TELEGRAM", "MAX", "WEB"];

const KIND_ICONS: Record<SourceChannelKind, ReactNode> = {
  TELEGRAM: <Send />,
  MAX: <MessageSquare />,
  WEB: <Globe />,
};

const KIND_TONES: Record<SourceChannelKind, IconTileTone> = {
  TELEGRAM: "primary",
  MAX: "primary",
  WEB: "neutral",
};

export function SourcesPage() {
  const sources = useMarketingStore((state) => state.sources);
  const toggleSource = useMarketingStore((state) => state.toggleSource);
  const logAudit = useAuditStore((state) => state.log);
  const [sheetOpen, setSheetOpen] = useState(false);

  const enabledCount = sources.filter((source) => source.enabled).length;

  const handleToggle = (sourceId: string) => {
    const source = sources.find((item) => item.id === sourceId);
    if (!source) return;
    toggleSource(sourceId);
    logAudit({
      category: "CONTENT",
      title: source.enabled ? "Источник отключён" : "Источник включён",
      detail: source.title,
    });
  };

  return (
    <div className="space-y-5 pb-6 pt-5">
      <PageHeading
        title="Источники"
        description="Каналы и сайты, из которых ИИ собирает идеи для подборок."
      />

      <InfoNote>
        Подключено {enabledCount} из {sources.length}. Подборки приходят по понедельникам, средам,
        четвергам и субботам с 08:00 до 09:00 МСК — пять новых идей за подборку.
      </InfoNote>

      {KIND_ORDER.map((kind) => {
        const group = sources.filter((source) => source.kind === kind);
        if (group.length === 0) return null;

        return (
          <section key={kind} className="space-y-2">
            <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              {SOURCE_KIND_LABELS[kind]}
            </h2>
            <CardList>
              {group.map((source, rowIndex) => (
                <div
                  key={source.id}
                  style={revealDelay(rowIndex)}
                  className="reveal-item flex items-center gap-3 px-4 py-3.5"
                >
                  <IconTile tone={KIND_TONES[source.kind]}>{KIND_ICONS[source.kind]}</IconTile>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-semibold leading-snug text-foreground">
                      {source.title}
                    </p>
                    <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
                      {source.handle}
                    </p>
                  </div>
                  <Switch
                    checked={source.enabled}
                    onCheckedChange={() => handleToggle(source.id)}
                    label={`Источник «${source.title}»`}
                  />
                </div>
              ))}
            </CardList>
          </section>
        );
      })}

      <Button
        variant="primary-soft"
        size="lg"
        className="w-full"
        onClick={() => setSheetOpen(true)}
      >
        <Plus className="size-5" aria-hidden="true" />
        Добавить источник
      </Button>

      <AddSourceSheet open={sheetOpen} onClose={() => setSheetOpen(false)} />
    </div>
  );
}
