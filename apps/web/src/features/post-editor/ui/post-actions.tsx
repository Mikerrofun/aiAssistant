"use client";

import { Check, Copy, X } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { StickyBar } from "@/shared/ui/sticky-bar";

export function PostActions({
  editable,
  approved,
  copied,
  copyFailed,
  onApprove,
  onCopy,
  onReject,
  onBack,
}: {
  editable: boolean;
  approved: boolean;
  copied: boolean;
  copyFailed: boolean;
  onApprove: () => void;
  onCopy: () => void;
  onReject: () => void;
  onBack: () => void;
}) {
  const copyLabel = copied ? "Скопировано" : "Скопировать текст и обложку";
  const copyIcon = copied ? (
    <Check className="size-[18px]" aria-hidden="true" />
  ) : (
    <Copy className="size-[18px]" aria-hidden="true" />
  );

  return (
    <StickyBar>
      {editable ? (
        <>
          <Button size="lg" className="w-full" onClick={onApprove}>
            <Check className="size-[18px]" aria-hidden="true" />
            Утвердить пост
          </Button>
          <Button size="lg" variant="secondary" className="mt-2 w-full" onClick={onCopy}>
            {copyIcon}
            {copyLabel}
          </Button>
          <Button
            variant="ghost"
            className="mt-1 w-full text-destructive hover:bg-destructive-soft hover:text-destructive"
            onClick={onReject}
          >
            <X className="size-4" aria-hidden="true" />
            Отклонить черновик
          </Button>
        </>
      ) : approved ? (
        <Button size="lg" variant="secondary" className="w-full" onClick={onCopy}>
          {copyIcon}
          {copyLabel}
        </Button>
      ) : (
        <Button size="lg" variant="secondary" className="w-full" onClick={onBack}>
          Вернуться к контенту
        </Button>
      )}

      {copyFailed ? (
        <p role="alert" className="mt-2 text-center text-[12px] font-medium text-destructive">
          Не удалось скопировать. Выделите текст и скопируйте вручную.
        </p>
      ) : null}
      <p className="mt-2 text-center text-[12px] text-muted-foreground">
        Публикация в канал остаётся ручной.
      </p>
    </StickyBar>
  );
}
