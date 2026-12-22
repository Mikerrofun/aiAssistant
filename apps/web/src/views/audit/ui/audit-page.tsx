"use client";

import { useState, type ReactNode } from "react";
import { CheckSquare, Folder, Mic, PenLine, ScrollText, SlidersHorizontal } from "lucide-react";
import { useAuditStore } from "@/entities/audit/model/store";
import {
  AUDIT_CATEGORY_LABELS,
  AUDIT_OUTCOME_LABELS,
  type AuditCategory,
} from "@/entities/audit/model/types";
import { formatDateTime } from "@/shared/lib/date";
import { revealDelay } from "@/shared/lib/motion";
import { Card } from "@/shared/ui/card";
import { Chip } from "@/shared/ui/chip";
import { EmptyState } from "@/shared/ui/empty-state";
import { IconTile } from "@/shared/ui/icon-tile";
import { PageHeading } from "@/shared/ui/page-heading";
import { SegmentedTabs } from "@/shared/ui/segmented-tabs";

type AuditFilter = "ALL" | AuditCategory;

const CATEGORY_ICONS: Record<AuditCategory, ReactNode> = {
  TASK: <CheckSquare />,
  PROJECT: <Folder />,
  CONTENT: <PenLine />,
  VOICE: <Mic />,
  SETTINGS: <SlidersHorizontal />,
};

const CATEGORY_ORDER: AuditCategory[] = ["TASK", "PROJECT", "CONTENT", "VOICE", "SETTINGS"];

export function AuditPage() {
  const events = useAuditStore((state) => state.events);
  const [filter, setFilter] = useState<AuditFilter>("ALL");

  const filteredEvents = filter === "ALL" ? events : events.filter((event) => event.category === filter);

  return (
    <div className="space-y-5 pb-6 pt-5">
      <PageHeading
        title="Журнал действий"
        description="Подтверждения, изменения и результаты операций ассистента."
      />

      <SegmentedTabs
        scrollable
        ariaLabel="Категории журнала"
        items={[
          { value: "ALL", label: "Все" },
          ...CATEGORY_ORDER.map((category) => ({
            value: category,
            label: AUDIT_CATEGORY_LABELS[category],
          })),
        ]}
        value={filter}
        onChange={(value) => setFilter(value as AuditFilter)}
      />

      {filteredEvents.length === 0 ? (
        <EmptyState
          icon={<ScrollText />}
          title="Событий пока нет"
          description="Здесь появятся действия ассистента и ваши подтверждения."
        />
      ) : (
        <div key={filter} className="animate-fade-in space-y-2.5">
          {filteredEvents.map((event, index) => (
            <Card
              key={event.id}
              style={revealDelay(index)}
              className="reveal-item flex gap-3 p-3.5"
            >
              <IconTile
                size="sm"
                tone={
                  event.outcome === "ERROR"
                    ? "destructive"
                    : event.outcome === "CANCELLED"
                      ? "neutral"
                      : "primary"
                }
                className="mt-0.5"
              >
                {CATEGORY_ICONS[event.category]}
              </IconTile>

              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-semibold leading-snug text-foreground text-pretty">
                  {event.title}
                </p>
                {event.detail ? (
                  <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground text-pretty">
                    {event.detail}
                  </p>
                ) : null}
                <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                  <Chip
                    tone={
                      event.outcome === "DONE"
                        ? "success"
                        : event.outcome === "ERROR"
                          ? "destructive"
                          : "neutral"
                    }
                  >
                    {AUDIT_OUTCOME_LABELS[event.outcome]}
                  </Chip>
                  <span className="text-[12px] text-muted-foreground">
                    {AUDIT_CATEGORY_LABELS[event.category]}
                  </span>
                  <span className="ml-auto text-[12px] text-muted-foreground">
                    {formatDateTime(event.createdAt)}
                  </span>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
