"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Clock3, Loader2, PenLine, X } from "lucide-react";
import { useMarketingStore } from "@/entities/marketing/model/store";
import type { Idea } from "@/entities/marketing/model/types";
import { useAuditStore } from "@/entities/audit/model/store";
import { formatLongDate, getTodayKey, shiftDateKey, pluralizeRu } from "@/shared/lib/date";
import { Button } from "@/shared/ui/button";
import { Sheet } from "@/shared/ui/sheet";

const DEFER_OPTIONS = [
  { days: 3, label: "Через 3 дня" },
  { days: 7, label: "Через неделю" },
  { days: 14, label: "Через 2 недели" },
];

export function IdeaActions({ idea, deferred }: { idea: Idea; deferred?: boolean }) {
  const router = useRouter();
  const createPostFromIdea = useMarketingStore((state) => state.createPostFromIdea);
  const deferIdea = useMarketingStore((state) => state.deferIdea);
  const rejectIdea = useMarketingStore((state) => state.rejectIdea);
  const logAudit = useAuditStore((state) => state.log);

  const [deferOpen, setDeferOpen] = useState(false);
  const [generating, setGenerating] = useState(false);

  const handleGenerate = () => {
    if (generating) return;
    setGenerating(true);

    window.setTimeout(() => {
      const postId = createPostFromIdea(idea.id);
      if (!postId) {
        setGenerating(false);
        return;
      }
      logAudit({
        category: "CONTENT",
        title: "Создан черновик поста",
        detail: `«${idea.title}»`,
      });
      router.push(`/content/posts/${postId}`);
    }, 600);
  };

  const handleReject = () => {
    rejectIdea(idea.id);
    logAudit({
      category: "CONTENT",
      title: "Идея отклонена",
      detail: `«${idea.title}»`,
      outcome: "CANCELLED",
    });
  };

  const handleDefer = (days: number) => {
    deferIdea(idea.id, days);
    logAudit({
      category: "CONTENT",
      title: `Идея отложена на ${days} ${pluralizeRu(days, ["день", "дня", "дней"])}`,
      detail: `«${idea.title}»`,
    });
    setDeferOpen(false);
  };

  return (
    <>
      <div className="flex w-full flex-col gap-2">
        <Button
          variant="primary-soft"
          size="sm"
          className="h-10 w-full"
          onClick={handleGenerate}
          disabled={generating}
        >
          {generating ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <PenLine className="size-4" aria-hidden="true" />
          )}
          {generating ? "Создаём черновик…" : "Создать пост"}
        </Button>
        <div className="flex gap-2">
          {!deferred ? (
            <Button variant="secondary" size="sm" className="flex-1" onClick={() => setDeferOpen(true)}>
              <Clock3 className="size-4" aria-hidden="true" />
              Отложить
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" className="flex-1" onClick={handleReject}>
            <X className="size-4" aria-hidden="true" />
            Отклонить
          </Button>
        </div>
      </div>

      <Sheet
        open={deferOpen}
        onClose={() => setDeferOpen(false)}
        title="Отложить идею"
        description="Идея вернётся в первой позиции ближайшей подборки после выбранного срока и будет помечена как отложенная вами."
      >
        <div className="space-y-2">
          {DEFER_OPTIONS.map((option) => (
            <button
              key={option.days}
              type="button"
              onClick={() => handleDefer(option.days)}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-border px-4 py-3.5 text-left outline-none transition-colors hover:bg-secondary/45 focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <span className="text-[15px] font-semibold text-foreground">{option.label}</span>
              <span className="text-[13px] font-medium text-muted-foreground">
                до {formatLongDate(shiftDateKey(getTodayKey(), option.days))}
              </span>
            </button>
          ))}
        </div>
      </Sheet>
    </>
  );
}
