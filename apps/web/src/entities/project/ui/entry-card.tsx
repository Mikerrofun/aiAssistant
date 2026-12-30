import type { CSSProperties } from "react";
import { CheckCircle2, History, RefreshCw } from "lucide-react";
import { formatDateTime } from "@/shared/lib/date";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Chip, type ChipTone } from "@/shared/ui/chip";
import {
  AGREEMENT_STATUS_LABELS,
  PROJECT_ENTRY_KIND_LABELS,
  type AgreementStatus,
  type ProjectEntry,
  type ProjectEntryKind,
} from "../model/types";

const ENTRY_TONES: Record<ProjectEntryKind, ChipTone> = {
  NOTE: "neutral",
  DECISION: "primary",
  AGREEMENT: "success",
  MATERIAL: "outline",
  CONTEXT: "neutral",
};

const AGREEMENT_TONES: Record<AgreementStatus, ChipTone> = {
  TENTATIVE: "outline",
  CONFIRMED: "success",
  REVISED: "neutral",
  CANCELLED: "destructive",
};

export function EntryCard({
  entry,
  busy = false,
  onConfirmAgreement,
  onSupersede,
  style,
}: {
  entry: ProjectEntry;
  busy?: boolean;
  onConfirmAgreement?: () => void;
  onSupersede?: () => void;
  style?: CSSProperties;
}) {
  const canConfirm =
    entry.isActive && entry.kind === "AGREEMENT" && entry.agreementStatus === "TENTATIVE";

  return (
    <Card
      style={style}
      className={
        entry.isActive
          ? "reveal-item p-4"
          : "reveal-item border-dashed bg-secondary/35 p-4 opacity-80"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip tone={ENTRY_TONES[entry.kind]}>{PROJECT_ENTRY_KIND_LABELS[entry.kind]}</Chip>
          {entry.kind === "AGREEMENT" && entry.agreementStatus ? (
            <Chip
              tone={AGREEMENT_TONES[entry.agreementStatus]}
              className={
                entry.agreementStatus === "TENTATIVE"
                  ? "border-amber-300 bg-amber-50 text-amber-800"
                  : undefined
              }
            >
              {AGREEMENT_STATUS_LABELS[entry.agreementStatus]}
            </Chip>
          ) : null}
          {!entry.isActive && entry.supersededById ? (
            <Chip tone="neutral">
              <History className="size-3" aria-hidden="true" />
              Заменена новой версией
            </Chip>
          ) : !entry.isActive ? (
            <Chip tone="neutral">В архиве</Chip>
          ) : null}
        </div>
        <span className="text-[12px] text-muted-foreground">{formatDateTime(entry.createdAt)}</span>
      </div>
      <h3 className="mt-2 text-[15px] font-semibold leading-snug text-foreground text-pretty">
        {entry.title}
      </h3>
      <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-muted-foreground text-pretty">
        {entry.body}
      </p>

      {entry.isActive && (canConfirm || onSupersede) ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/70 pt-2.5">
          {canConfirm && onConfirmAgreement ? (
            <Button size="sm" variant="primary-soft" disabled={busy} onClick={onConfirmAgreement}>
              <CheckCircle2 className="size-3.5" aria-hidden="true" />
              Подтвердить договорённость
            </Button>
          ) : null}
          {onSupersede ? (
            <Button size="sm" variant="ghost" disabled={busy} onClick={onSupersede}>
              <RefreshCw className="size-3.5" aria-hidden="true" />
              Обновить версией
            </Button>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
