"use client";

import { Field, Input, Textarea } from "@/shared/ui/field";

export function GenerateOwnStep({
  title,
  titleError,
  notes,
  notesError,
  onTitleChange,
  onNotesChange,
}: {
  title: string;
  titleError: string | null;
  notes: string;
  notesError: string | null;
  onTitleChange: (value: string) => void;
  onNotesChange: (value: string) => void;
}) {
  return (
    <div className="space-y-4">
      <Field label="Тема или заголовок" htmlFor="generate-title" error={titleError ?? undefined}>
        <Input
          id="generate-title"
          value={title}
          onChange={(event) => onTitleChange(event.target.value)}
          placeholder="Например, почему движение начинается с людей"
          invalid={Boolean(titleError)}
        />
      </Field>
      <Field
        label="Тезисы и факты"
        htmlFor="generate-notes"
        error={notesError ?? undefined}
        hint="Чем конкретнее тезисы, тем точнее будет текст."
      >
        <Textarea
          id="generate-notes"
          value={notes}
          onChange={(event) => onNotesChange(event.target.value)}
          placeholder="Опишите идею, факты или тезисы будущей публикации"
          rows={6}
          invalid={Boolean(notesError)}
        />
      </Field>
    </div>
  );
}
