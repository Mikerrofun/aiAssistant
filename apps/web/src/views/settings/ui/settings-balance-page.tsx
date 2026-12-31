"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { ChevronDown, Loader2, Mic, PenLine, ReceiptText, RefreshCw } from "lucide-react";
import { useBillingStore } from "@/entities/billing/model/store";
import {
  ASSISTANT_STAGE_LABELS,
  ASSISTANT_STAGE_ORDER,
  formatUsd,
  type BillingOperation,
} from "@/entities/billing/model/types";
import { formatDateTime } from "@/shared/lib/date";
import { cn } from "@/shared/lib/cn";
import { revealDelay } from "@/shared/lib/motion";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Chip } from "@/shared/ui/chip";
import { EmptyState } from "@/shared/ui/empty-state";
import { IconTile } from "@/shared/ui/icon-tile";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";

const subscribeNoop = () => () => {};

function getStatusLabel(status: BillingOperation["status"]): string {
  if (status === "FAILED") return "Ошибка";
  if (status === "PROCESSING") return "В обработке";
  return "Выполнено";
}

function getStageEntries(operation: BillingOperation) {
  return ASSISTANT_STAGE_ORDER.map((stageKey) => ({
    key: stageKey,
    label: ASSISTANT_STAGE_LABELS[stageKey],
    value: operation.costs[stageKey],
  })).filter((entry) => typeof entry.value === "number" && Number.isFinite(entry.value));
}

export function SettingsBalancePage() {
  const isClient = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  const balanceUsd = useBillingStore((state) => state.balanceUsd);
  const operations = useBillingStore((state) => state.operations);
  const isSyncing = useBillingStore((state) => state.isSyncing);
  const syncError = useBillingStore((state) => state.syncError);
  const lastSyncedAt = useBillingStore((state) => state.lastSyncedAt);
  const syncBilling = useBillingStore((state) => state.syncBilling);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    void syncBilling();
  }, [syncBilling]);

  const visibleBalance = isClient ? balanceUsd : 0;
  const visibleOperations = isClient ? operations : [];
  const totalSpentUsd = visibleOperations.reduce((sum, op) => sum + op.totalCostUsd, 0);

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-5 pb-8 pt-5">
      <PageHeading
        title="Баланс и расход"
        description="Списания в USD за AI-операции ассистента."
        action={
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Обновить баланс и расходы"
            disabled={isSyncing}
            onClick={() => void syncBilling()}
          >
            <RefreshCw className={isSyncing ? "size-4 animate-spin" : "size-4"} aria-hidden="true" />
          </Button>
        }
      />

      <Card className="reveal-item p-5">
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
          На балансе
        </p>
        <p className="mt-2 font-display text-[36px] font-extrabold leading-none tracking-[-0.03em] tabular-nums text-foreground">
          {formatUsd(visibleBalance)}
        </p>
        <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">
          Списывается только за транскрибацию и LLM-этапы обработки.
          {visibleOperations.length > 0 ? (
            <>
              {" "}
              По загруженным операциям: <span className="font-medium tabular-nums text-foreground">{formatUsd(totalSpentUsd)}</span>.
            </>
          ) : null}
        </p>
      </Card>

      {isClient && syncError ? <InfoNote tone="warning">{syncError}</InfoNote> : null}

      {isClient && (isSyncing || lastSyncedAt) ? (
        <div className="flex items-center gap-2 px-1 text-[12px] text-muted-foreground">
          {isSyncing ? (
            <>
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              <span>Проверяем баланс и списания…</span>
            </>
          ) : lastSyncedAt ? (
            <span>Обновлено {formatDateTime(lastSyncedAt)}</span>
          ) : null}
        </div>
      ) : null}

      <section className="space-y-2">
        <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
          Списания по запускам
        </h2>
        {visibleOperations.length === 0 ? (
          <EmptyState
            icon={<ReceiptText />}
            title={isSyncing ? "Загружаем списания…" : "Расходов пока нет"}
            description="Списания появятся здесь после первых AI-операций."
          />
        ) : (
          <div className="space-y-2.5">
            {visibleOperations.map((operation, index) => {
              const stageEntries = getStageEntries(operation);
              const isExpanded = Boolean(expandedIds[operation.id]);
              const hasBreakdown = stageEntries.length > 0;

              return (
                <Card
                  key={operation.id}
                  style={revealDelay(index)}
                  className="reveal-item overflow-hidden"
                >
                  <button
                    type="button"
                    disabled={!hasBreakdown}
                    onClick={() => hasBreakdown && toggleExpanded(operation.id)}
                    className={cn(
                      "flex w-full gap-3 p-3.5 text-left outline-none transition-colors duration-200",
                      hasBreakdown
                        ? "hover:bg-secondary/40 focus-visible:bg-secondary/50 active:bg-secondary/50"
                        : "cursor-default",
                    )}
                    aria-expanded={hasBreakdown ? isExpanded : undefined}
                  >
                    <IconTile
                      size="sm"
                      tone={operation.status === "FAILED" ? "destructive" : "primary"}
                      className="mt-0.5"
                    >
                      {operation.source === "text" ? <PenLine /> : <Mic />}
                    </IconTile>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[14px] font-semibold leading-snug text-foreground text-pretty">
                          {operation.title}
                        </p>
                        <div className="flex shrink-0 items-center gap-1">
                          <span className="text-[13px] font-semibold tabular-nums text-foreground">
                            {operation.totalCostUsd > 0 ? formatUsd(-operation.totalCostUsd) : "$0.00"}
                          </span>
                          {hasBreakdown ? (
                            <ChevronDown
                              className={cn(
                                "size-4 text-muted-foreground transition-transform duration-200",
                                isExpanded && "rotate-180",
                              )}
                              aria-hidden="true"
                            />
                          ) : null}
                        </div>
                      </div>

                      {operation.detail ? (
                        <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground text-pretty">
                          {operation.detail}
                        </p>
                      ) : null}

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                        <Chip
                          tone={
                            operation.status === "DONE"
                              ? "success"
                              : operation.status === "FAILED"
                                ? "destructive"
                                : "primary"
                          }
                        >
                          {getStatusLabel(operation.status)}
                        </Chip>
                        {hasBreakdown ? (
                          <span className="text-[12px] text-muted-foreground">
                            Этапов: {stageEntries.length}
                          </span>
                        ) : null}
                        <span className="ml-auto text-[12px] text-muted-foreground">
                          {formatDateTime(operation.createdAt)}
                        </span>
                      </div>
                    </div>
                  </button>

                  {hasBreakdown && isExpanded ? (
                    <div className="border-t border-border/80 bg-secondary/25 px-4 py-2.5">
                      <div className="space-y-1.5">
                        {stageEntries.map((stage) => (
                          <div
                            key={stage.key}
                            className="flex items-center justify-between gap-3 text-[12px]"
                          >
                            <span className="text-muted-foreground">{stage.label}</span>
                            <span className="font-medium tabular-nums text-foreground">
                              {formatUsd(stage.value as number)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <InfoNote>
        Баланс хранится на стороне сервиса и автоматически уменьшается при каждом запуске ассистента.
        Пополнение выполняется вручную на стороне базы данных.
      </InfoNote>
    </div>
  );
}
