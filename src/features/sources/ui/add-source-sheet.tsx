"use client";

import { useState } from "react";
import { useMarketingStore } from "@/entities/marketing/model/store";
import { SOURCE_KIND_LABELS, type SourceChannelKind } from "@/entities/marketing/model/types";
import { useAuditStore } from "@/entities/audit/model/store";
import { Button } from "@/shared/ui/button";
import { Field, Input, Select } from "@/shared/ui/field";
import { Sheet } from "@/shared/ui/sheet";

type FieldErrors = Partial<Record<"title" | "handle", string>>;

const CHANNEL_KINDS: SourceChannelKind[] = ["TELEGRAM", "MAX", "WEB"];

export function AddSourceSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const addSource = useMarketingStore((state) => state.addSource);
  const logAudit = useAuditStore((state) => state.log);

  const [kind, setKind] = useState<SourceChannelKind>("TELEGRAM");
  const [title, setTitle] = useState("");
  const [handle, setHandle] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});

  const reset = () => {
    setKind("TELEGRAM");
    setTitle("");
    setHandle("");
    setErrors({});
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors: FieldErrors = {};
    if (!title.trim()) nextErrors.title = "Укажите название источника";
    if (!handle.trim()) nextErrors.handle = "Укажите ссылку или username";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    addSource({ kind, title, handle });
    logAudit({
      category: "CONTENT",
      title: "Добавлен источник идей",
      detail: `${SOURCE_KIND_LABELS[kind]} · ${title.trim()}`,
    });
    reset();
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={handleClose}
      title="Новый источник"
      description="ИИ будет учитывать публикации из этого источника при подготовке подборок идей."
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <Field label="Тип источника" htmlFor="source-kind">
          <Select
            id="source-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as SourceChannelKind)}
          >
            {CHANNEL_KINDS.map((value) => (
              <option key={value} value={value}>
                {SOURCE_KIND_LABELS[value]}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Название" htmlFor="source-title" error={errors.title}>
          <Input
            id="source-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Например, «Социальное партнёрство»"
            invalid={Boolean(errors.title)}
          />
        </Field>

        <Field
          label="Ссылка или username"
          htmlFor="source-handle"
          error={errors.handle}
          hint="Канал, профиль или адрес сайта, откуда берутся материалы."
        >
          <Input
            id="source-handle"
            value={handle}
            onChange={(event) => setHandle(event.target.value)}
            placeholder="@channel или https://example.ru"
            invalid={Boolean(errors.handle)}
          />
        </Field>

        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={handleClose}>
            Отмена
          </Button>
          <Button type="submit" className="flex-1">
            Добавить источник
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
