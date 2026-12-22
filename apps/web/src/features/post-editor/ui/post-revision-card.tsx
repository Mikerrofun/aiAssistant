"use client";

import { Check, Loader2, Send } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Textarea } from "@/shared/ui/field";

export function PostRevisionCard({
  remark,
  revising,
  revisionNotice,
  onChangeRemark,
  onSubmit,
}: {
  remark: string;
  revising: boolean;
  revisionNotice: string | null;
  onChangeRemark: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <Card className="p-4">
      <Field
        label="Что изменить в тексте?"
        htmlFor="post-remark"
        hint="Опишите замечание обычным сообщением — появится новая версия, предыдущая сохранится."
      >
        <Textarea
          id="post-remark"
          value={remark}
          onChange={(event) => onChangeRemark(event.target.value)}
          placeholder="Например: сделайте короче и добавьте призыв присоединиться"
          rows={2}
        />
      </Field>
      <Button
        className="mt-3 w-full"
        onClick={onSubmit}
        disabled={remark.trim().length < 2 || revising}
      >
        {revising ? (
          <Loader2 className="size-4.5 animate-spin" aria-hidden="true" />
        ) : (
          <Send className="size-4.5" aria-hidden="true" />
        )}
        {revising ? "Создаём новую версию…" : "Отправить замечание"}
      </Button>
      {revisionNotice ? (
        <p
          role="status"
          className="reveal-item mt-3 flex items-start gap-2 rounded-xl bg-success-soft px-3.5 py-2.5 text-[13px] font-medium leading-relaxed text-success"
        >
          <Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {revisionNotice}
        </p>
      ) : null}
    </Card>
  );
}
