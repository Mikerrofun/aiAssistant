"use client";

import Link from "next/link";
import { Check, History, Loader2, Pencil, RefreshCw } from "lucide-react";
import type { Post } from "@/entities/marketing/model/types";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Textarea } from "@/shared/ui/field";

export function PostTextCard({
  post,
  editable,
  editing,
  draftText,
  revising,
  onStartEdit,
  onChangeDraft,
  onSave,
  onCancelEdit,
  onRevise,
}: {
  post: Post;
  editable: boolean;
  editing: boolean;
  draftText: string;
  revising: boolean;
  onStartEdit: () => void;
  onChangeDraft: (value: string) => void;
  onSave: () => void;
  onCancelEdit: () => void;
  onRevise: (value: string) => void;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
          Текст поста
        </p>
        {editable && !editing ? (
          <button
            type="button"
            onClick={onStartEdit}
            className="inline-flex items-center gap-1.5 rounded text-[13px] font-semibold text-primary outline-none transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <Pencil className="size-3.5" aria-hidden="true" />
            Редактировать
          </button>
        ) : null}
      </div>

      {editing ? (
        <div className="mt-3 space-y-3">
          <Textarea
            aria-label="Текст поста"
            value={draftText}
            onChange={(event) => onChangeDraft(event.target.value)}
            rows={12}
            className="min-h-56"
          />
          <div className="flex gap-2">
            <Button size="sm" onClick={onSave}>
              <Check className="size-4" aria-hidden="true" />
              Сохранить
            </Button>
            <Button size="sm" variant="secondary" onClick={onCancelEdit}>
              Отмена
            </Button>
          </div>
        </div>
      ) : (
        <div key={post.text} className="animate-fade-in mt-3 space-y-3.5">
          {post.text.split(/\n{2,}/).map((paragraph, index) => (
            <p key={index} className="text-[15px] leading-[1.65] text-foreground text-pretty">
              {paragraph}
            </p>
          ))}
        </div>
      )}

      {!editing ? (
        <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/70 pt-3">
          {post.versions.length > 1 ? (
            <Link
              href={`/content/posts/${post.id}/versions`}
              className="inline-flex items-center gap-1.5 rounded text-[13px] font-semibold text-primary outline-none transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <History className="size-4" aria-hidden="true" />
              История версий · {post.versions.length}
            </Link>
          ) : (
            <span className="text-[12px] text-muted-foreground">Версия 1</span>
          )}
          {editable ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onRevise("Перегенерировать текст с сохранением смысла")}
              disabled={revising}
            >
              {revising ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="size-4" aria-hidden="true" />
              )}
              Перегенерировать текст
            </Button>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
