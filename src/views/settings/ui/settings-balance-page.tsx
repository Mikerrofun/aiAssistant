"use client";

import type { ReactNode } from "react";
import { Layers, Mic, ReceiptText, Sparkles } from "lucide-react";
import { useBillingStore } from "@/entities/billing/model/store";
import {
  formatRubles,
  type BillingOperationKind,
} from "@/entities/billing/model/types";
import { revealDelay } from "@/shared/lib/motion";
import { Card, CardList } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/empty-state";
import { InfoNote } from "@/shared/ui/info-note";
import { ListRow } from "@/shared/ui/list-row";
import { PageHeading } from "@/shared/ui/page-heading";

const OPERATION_ICONS: Record<BillingOperationKind, ReactNode> = {
  VOICE: <Mic />,
  CONTENT: <Sparkles />,
  IDEAS: <Layers />,
  TOTAL: <ReceiptText />,
};

export function SettingsBalancePage() {
  const balance = useBillingStore((state) => state.balance);
  const operations = useBillingStore((state) => state.operations);

  return (
    <div className="space-y-5 pb-6 pt-5">
      <PageHeading
        title="Баланс и расход"
        description="Списания за AI-операции ассистента."
      />

      <Card className="reveal-item p-5">
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
          На балансе
        </p>
        <p className="mt-2 font-display text-[36px] font-extrabold leading-none tracking-[-0.03em] tabular-nums text-foreground">
          {formatRubles(balance)}
        </p>
        <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">
          Расходуется только на транскрибацию, генерацию текста и обложек. Задачи, проекты, сводки
          и журнал действий — без списаний.
        </p>
      </Card>

      <section className="space-y-2">
        <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
          Расход за неделю
        </h2>
        {operations.length === 0 ? (
          <EmptyState
            icon={<ReceiptText />}
            title="Расходов пока нет"
            description="Списания появятся здесь после первых AI-операций."
          />
        ) : (
          <CardList>
            {operations.map((operation, index) => (
              <ListRow
                key={operation.id}
                icon={OPERATION_ICONS[operation.kind]}
                title={operation.title}
                subtitle={operation.subtitle}
                value={formatRubles(operation.amount)}
                className="reveal-item"
                style={revealDelay(index)}
              />
            ))}
          </CardList>
        )}
      </section>

      <InfoNote>
        История списаний будет доступна после подключения платёжного модуля. Баланс и лимиты
        настраиваются на стороне сервиса.
      </InfoNote>
    </div>
  );
}
