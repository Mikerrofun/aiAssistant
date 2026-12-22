import type { CSSProperties } from "react";
import { formatDateTime } from "@/shared/lib/date";
import { Card } from "@/shared/ui/card";
import { Chip, type ChipTone } from "@/shared/ui/chip";
import {
  PROJECT_ENTRY_KIND_LABELS,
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

export function EntryCard({ entry, style }: { entry: ProjectEntry; style?: CSSProperties }) {
  return (
    <Card style={style} className="reveal-item p-4">
      <div className="flex items-center justify-between gap-2">
        <Chip tone={ENTRY_TONES[entry.kind]}>{PROJECT_ENTRY_KIND_LABELS[entry.kind]}</Chip>
        <span className="text-[12px] text-muted-foreground">{formatDateTime(entry.createdAt)}</span>
      </div>
      <h3 className="mt-2 text-[15px] font-semibold leading-snug text-foreground text-pretty">
        {entry.title}
      </h3>
      <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground text-pretty">
        {entry.body}
      </p>
    </Card>
  );
}
