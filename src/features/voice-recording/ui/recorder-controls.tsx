"use client";

import { Square } from "lucide-react";
import { Button } from "@/shared/ui/button";

export function RecorderControls({
  onStop,
  onCancel,
  stopDisabled,
  cancelDisabled,
}: {
  onStop: () => void;
  onCancel: () => void;
  stopDisabled?: boolean;
  cancelDisabled?: boolean;
}) {
  return (
    <div className="space-y-1">
      <Button variant="danger" size="lg" className="w-full" onClick={onStop} disabled={stopDisabled}>
        <Square className="size-4 fill-current" aria-hidden="true" />
        Остановить запись
      </Button>
      <Button
        variant="ghost"
        className="w-full text-primary-soft-foreground hover:bg-primary-soft hover:text-primary-soft-foreground"
        onClick={onCancel}
        disabled={cancelDisabled}
      >
        Отменить запись
      </Button>
    </div>
  );
}
