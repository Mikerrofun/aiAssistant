"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FileText, History, Loader2 } from "lucide-react";
import {
  ApiError,
  fetchRun,
  fetchRuns,
  type TranscriptRun,
} from "@/features/voice-recording";
import { cn } from "@/shared/lib/cn";
import { formatDateTime } from "@/shared/lib/date";
import { buttonStyles } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/empty-state";
import { PageHeading } from "@/shared/ui/page-heading";

export function VoiceReviewPage({ runId }: { runId?: string }) {
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [runs, setRuns] = useState<TranscriptRun[]>([]);
  const [selected, setSelected] = useState<TranscriptRun | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      try {
        const history = await fetchRuns(50);
        if (cancelled) return;

        let run: TranscriptRun | null = history[0] ?? null;
        if (runId) {
          try {
            run = await fetchRun(runId);
          } catch (caught) {
            if (cancelled) return;
            if (!(caught instanceof ApiError) || caught.code !== "run_not_found") {
              run = history[0] ?? null;
            }
          }
        }

        if (cancelled) return;
        setRuns(history);
        setSelected(run);
        setUnavailable(false);
      } catch {
        if (cancelled) return;
        setUnavailable(true);
        setRuns([]);
        setSelected(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [runId]);

  if (loading) {
    return (
      <div className="space-y-5 pb-6 pt-5">
        <PageHeading title="Итоговый транскрипт" description="Финальный текст после очистки и проверки." />
        <Card className="flex items-center justify-center gap-2 rounded-[24px] px-5 py-10 text-[13px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Загружаем историю…
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-6 pt-5">
      <PageHeading
        title="Итоговый транскрипт"
        description="Финальный текст после очистки и проверки."
        action={
          <Link href="/voice" className={buttonStyles({ variant: "outline", size: "sm" })}>
            Новая запись
          </Link>
        }
      />

      {unavailable ? (
        <EmptyState
          icon={<FileText />}
          title="История пока недоступна"
          description="Не удалось связаться с сервером. Попробуйте открыть страницу чуть позже."
          action={
            <Link href="/voice" className={buttonStyles({ variant: "primary", size: "sm" })}>
              К записи
            </Link>
          }
        />
      ) : !selected ? (
        <EmptyState
          icon={<FileText />}
          title="Пока нет транскриптов"
          description="Запишите голос или отправьте текст — итоговый транскрипт появится здесь."
          action={
            <Link href="/voice" className={buttonStyles({ variant: "primary", size: "sm" })}>
              Перейти к записи
            </Link>
          }
        />
      ) : (
        <>
          <Card className="rounded-[24px] p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-primary">
                <FileText className="size-3.5" aria-hidden="true" />
                Финальный текст
              </span>
              <time dateTime={selected.createdAt} className="text-[12px] text-muted-foreground">
                {formatDateTime(selected.createdAt)}
              </time>
            </div>
            <p className="mt-3 whitespace-pre-wrap font-sans text-[15px] leading-relaxed text-foreground">
              {selected.text}
            </p>
          </Card>

          <section aria-labelledby="voice-history-title" className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2
                id="voice-history-title"
                className="inline-flex items-center gap-1.5 text-[13px] font-bold text-foreground"
              >
                <History className="size-4 text-muted-foreground" aria-hidden="true" />
                История
              </h2>
              <span className="text-[12px] text-muted-foreground">{runs.length}</span>
            </div>

            {runs.length > 0 ? (
              <Card className="overflow-hidden rounded-[20px]">
                <ul className="divide-y divide-border/80">
                  {runs.map((run) => {
                    const active = run.id === selected.id;
                    return (
                      <li key={run.id}>
                        <Link
                          href={`/voice/review?runId=${encodeURIComponent(run.id)}`}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "flex flex-col gap-1 px-4 py-3 outline-none transition-colors duration-200 focus-visible:bg-secondary/70",
                            active ? "bg-primary-soft/60" : "hover:bg-secondary/50",
                          )}
                        >
                          <span className="line-clamp-2 text-[14px] leading-relaxed text-foreground">
                            {run.text}
                          </span>
                          <time dateTime={run.createdAt} className="text-[12px] text-muted-foreground">
                            {formatDateTime(run.createdAt)}
                          </time>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            ) : null}
          </section>
        </>
      )}
    </div>
  );
}
