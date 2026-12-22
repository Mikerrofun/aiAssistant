"use client";

import { Link2 } from "lucide-react";
import { Field, Input, Textarea } from "@/shared/ui/field";

export function GenerateLinkStep({
  url,
  urlError,
  comment,
  onUrlChange,
  onCommentChange,
}: {
  url: string;
  urlError: string | null;
  comment: string;
  onUrlChange: (value: string) => void;
  onCommentChange: (value: string) => void;
}) {
  return (
    <div className="space-y-4">
      <Field
        label="Ссылка на материал"
        htmlFor="generate-url"
        error={urlError ?? undefined}
        hint="Ссылка на статью, публикацию или пресс-релиз"
      >
        <Input
          id="generate-url"
          type="url"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          value={url}
          onChange={(event) => onUrlChange(event.target.value)}
          placeholder="https://example.ru/article"
          leadingIcon={<Link2 />}
          invalid={Boolean(urlError)}
        />
      </Field>
      <Field label="Комментарий" htmlFor="generate-comment" optional>
        <Textarea
          id="generate-comment"
          value={comment}
          onChange={(event) => onCommentChange(event.target.value)}
          placeholder="Что важно взять из материала"
          rows={3}
        />
      </Field>
    </div>
  );
}
