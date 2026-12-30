"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useAuditStore } from "@/entities/audit/model/store";
import { useProjectStore } from "@/entities/project/model/store";
import { PROJECT_ENTRY_KIND_LABELS, type ProjectEntryKind } from "@/entities/project/model/types";
import { Button } from "@/shared/ui/button";
import { Field, Input, Select, Textarea } from "@/shared/ui/field";
import { InfoNote } from "@/shared/ui/info-note";
import { Sheet } from "@/shared/ui/sheet";

type FieldErrors = Partial<Record<"title" | "body" | "submit", string>>;

export function AddEntrySheet({
  open,
  onClose,
  projectId,
  projectName,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
  projectName: string;
}) {
  const addEntry = useProjectStore((state) => state.addEntry);
  const logAudit = useAuditStore((state) => state.log);

  const [kind, setKind] = useState<ProjectEntryKind>("NOTE");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});

  const reset = () => {
    setKind("NOTE");
    setTitle("");
    setBody("");
    setErrors({});
  };

  const handleClose = () => {
    if (submitting) return;
    reset();
    onClose();
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const nextErrors: FieldErrors = {};
    if (!title.trim()) nextErrors.title = "Укажите заголовок";
    if (!body.trim()) nextErrors.body = "Добавьте текст записи";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      await addEntry({ projectId, kind, title, body });
      logAudit({
        category: "PROJECT",
        title: "Добавлена запись в проект",
        detail: `«${projectName}» · ${PROJECT_ENTRY_KIND_LABELS[kind]}: ${title.trim()}`,
      });
      reset();
      onClose();
    } catch (caught) {
      setErrors({
        submit: caught instanceof Error ? caught.message : "Не удалось сохранить запись",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={handleClose}
      title="Новая запись"
      description={`Заметка, решение, договорённость или материал для проекта «${projectName}».`}
    >
      <form
        id="project-entry-form"
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
        className="space-y-4"
      >
        <Field label="Тип записи" htmlFor="entry-kind">
          <Select
            id="entry-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as ProjectEntryKind)}
          >
            {Object.entries(PROJECT_ENTRY_KIND_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>

        {kind === "AGREEMENT" ? (
          <InfoNote>
            Договорённость создаётся со статусом «Предварительная» — подтвердить её можно прямо в
            карточке после согласования.
          </InfoNote>
        ) : null}

        <Field label="Заголовок" htmlFor="entry-title" error={errors.title}>
          <Input
            id="entry-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="О чём эта запись"
            invalid={Boolean(errors.title)}
          />
        </Field>

        <Field label="Текст" htmlFor="entry-body" error={errors.body}>
          <Textarea
            id="entry-body"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Суть заметки, решения или договорённости"
            rows={4}
            invalid={Boolean(errors.body)}
          />
        </Field>

        {errors.submit ? (
          <p role="alert" className="text-[12px] font-medium text-destructive">
            {errors.submit}
          </p>
        ) : null}

        <div className="flex gap-2 pt-1">
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            onClick={handleClose}
            disabled={submitting}
          >
            Отмена
          </Button>
          <Button type="submit" className="flex-1" disabled={submitting}>
            {submitting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            Добавить
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
