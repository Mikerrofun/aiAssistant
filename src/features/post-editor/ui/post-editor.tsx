"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  History,
  Loader2,
  Pencil,
  RefreshCw,
  Send,
  X,
} from "lucide-react";
import { useMarketingStore } from "@/entities/marketing/model/store";
import { useAuditStore } from "@/entities/audit/model/store";
import { formatDateTime } from "@/shared/lib/date";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Textarea } from "@/shared/ui/field";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";
import { StickyBar } from "@/shared/ui/sticky-bar";

export function PostEditor({ postId }: { postId: string }) {
  const router = useRouter();

  const post = useMarketingStore((state) => state.posts.find((item) => item.id === postId));
  const revisePost = useMarketingStore((state) => state.revisePost);
  const updatePostText = useMarketingStore((state) => state.updatePostText);
  const regenerateImage = useMarketingStore((state) => state.regenerateImage);
  const approvePost = useMarketingStore((state) => state.approvePost);
  const rejectPost = useMarketingStore((state) => state.rejectPost);
  const logAudit = useAuditStore((state) => state.log);

  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [remark, setRemark] = useState("");
  const [revisionNotice, setRevisionNotice] = useState<string | null>(null);
  const [revising, setRevising] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  if (!post) return null;

  const approved = post.status === "APPROVED";
  const editable = post.status === "GENERATED";

  const handleStartEdit = () => {
    setDraftText(post.text);
    setEditing(true);
  };

  const handleSaveText = () => {
    const nextText = draftText.trim();
    if (nextText && nextText !== post.text) {
      updatePostText(postId, nextText);
      logAudit({
        category: "CONTENT",
        title: "Текст поста изменён вручную",
        detail: `«${post.title}»`,
      });
    }
    setEditing(false);
  };

  const handleRevise = (value: string) => {
    if (revising) return;
    setRevising(true);
    setRevisionNotice(null);

    window.setTimeout(() => {
      revisePost(postId, value);
      setRevising(false);
      setRevisionNotice("Готова новая версия — проверьте текст выше.");
      logAudit({
        category: "CONTENT",
        title: "Запрошена новая версия текста",
        detail: `«${post.title}» · ${value}`,
      });
    }, 700);
  };

  const handleSubmitRemark = () => {
    const value = remark.trim();
    if (value.length < 2) return;
    setRemark("");
    handleRevise(value);
  };

  const handleRegenerateImage = () => {
    if (imageBusy) return;
    setImageBusy(true);

    window.setTimeout(() => {
      regenerateImage(postId);
      setImageBusy(false);
      logAudit({
        category: "CONTENT",
        title: "Обложка перегенерирована",
        detail: `«${post.title}»`,
      });
    }, 650);
  };

  const handleApprove = () => {
    approvePost(postId);
    logAudit({
      category: "CONTENT",
      title: "Пост утверждён",
      detail: `«${post.title}»`,
    });
  };

  const handleReject = () => {
    rejectPost(postId);
    logAudit({
      category: "CONTENT",
      title: "Черновик отклонён",
      detail: `«${post.title}»`,
      outcome: "CANCELLED",
    });
    router.push("/content");
  };

  const handleCopy = async () => {
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(`${post.title}\n\n${post.text}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyFailed(true);
    }
  };

  return (
    <div className="flex min-h-full flex-col pt-5">
      <div className="flex-1 space-y-4">
        <PageHeading
          title={approved ? "Утверждённый пост" : "Черновик поста"}
          description={
            approved
              ? "Пост одобрен. Автоматической публикации нет — разместите его вручную."
              : "Прочитайте текст и проверьте обложку."
          }
        />

        <p className="text-[13px] leading-relaxed text-muted-foreground">
          {post.sourceLabel ? `${post.sourceLabel} · ` : ""}
          обновлён {formatDateTime(post.updatedAt)}
        </p>

        {approved ? (
          <InfoNote
            tone="success"
            icon={<Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}
          >
            Пост утверждён и сохранён в архиве материалов. Публикация в канал остаётся ручной.
          </InfoNote>
        ) : null}

        <Card className="p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              Текст поста
            </p>
            {editable && !editing ? (
              <button
                type="button"
                onClick={handleStartEdit}
                className="inline-flex items-center gap-1.5 rounded text-[13px] font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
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
                onChange={(event) => setDraftText(event.target.value)}
                rows={12}
                className="min-h-56"
              />
              <div className="flex gap-2">
                <Button size="sm" onClick={handleSaveText}>
                  <Check className="size-4" aria-hidden="true" />
                  Сохранить
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setEditing(false)}>
                  Отмена
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-3 space-y-3.5">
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
                  className="inline-flex items-center gap-1.5 rounded text-[13px] font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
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
                  onClick={() => handleRevise("Перегенерировать текст с сохранением смысла")}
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

        <Card className="overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-4 pt-4">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              Изображение
            </p>
            {editable ? (
              <button
                type="button"
                onClick={handleRegenerateImage}
                disabled={imageBusy}
                className="inline-flex items-center gap-1.5 rounded text-[13px] font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50"
              >
                {imageBusy ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="size-4" aria-hidden="true" />
                )}
                {imageBusy ? "Обновляем…" : "Перегенерировать"}
              </button>
            ) : null}
          </div>

          <div className="relative mx-4 mb-2 mt-3 aspect-[16/10] overflow-hidden rounded-xl bg-secondary">
            <Image
              src={post.imageUrl}
              alt={`Обложка поста «${post.title}»`}
              fill
              sizes="(max-width: 430px) 100vw, 430px"
              className="object-cover"
            />
            {imageBusy ? (
              <div className="absolute inset-0 flex items-center justify-center bg-backdrop/45 text-[13px] font-semibold text-primary-foreground backdrop-blur-[1px]">
                <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                Новая обложка…
              </div>
            ) : null}
          </div>
          <p className="px-4 pb-4 text-[12px] text-muted-foreground">
            Версия обложки {post.imageVersion}
          </p>
        </Card>

        {editable ? (
          <Card className="p-4">
            <Field
              label="Что изменить в тексте?"
              htmlFor="post-remark"
              hint="Опишите замечание обычным сообщением — появится новая версия, предыдущая сохранится."
            >
              <Textarea
                id="post-remark"
                value={remark}
                onChange={(event) => {
                  setRemark(event.target.value);
                  if (revisionNotice) setRevisionNotice(null);
                }}
                placeholder="Например: сделайте короче и добавьте призыв присоединиться"
                rows={2}
              />
            </Field>
            <Button
              className="mt-3 w-full"
              onClick={handleSubmitRemark}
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
                className="mt-3 flex items-start gap-2 rounded-xl bg-success-soft px-3.5 py-2.5 text-[13px] font-medium leading-relaxed text-success"
              >
                <Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {revisionNotice}
              </p>
            ) : null}
          </Card>
        ) : null}
      </div>

      <StickyBar>
        {editable ? (
          <>
            <Button size="lg" className="w-full" onClick={handleApprove}>
              <Check className="size-[18px]" aria-hidden="true" />
              Утвердить пост
            </Button>
            <Button size="lg" variant="secondary" className="mt-2 w-full" onClick={handleCopy}>
              {copied ? (
                <Check className="size-[18px]" aria-hidden="true" />
              ) : (
                <Copy className="size-[18px]" aria-hidden="true" />
              )}
              {copied ? "Скопировано" : "Скопировать текст и обложку"}
            </Button>
            <Button
              variant="ghost"
              className="mt-1 w-full text-destructive hover:bg-destructive-soft hover:text-destructive"
              onClick={handleReject}
            >
              <X className="size-4" aria-hidden="true" />
              Отклонить черновик
            </Button>
          </>
        ) : approved ? (
          <Button size="lg" variant="secondary" className="w-full" onClick={handleCopy}>
            {copied ? (
              <Check className="size-[18px]" aria-hidden="true" />
            ) : (
              <Copy className="size-[18px]" aria-hidden="true" />
            )}
            {copied ? "Скопировано" : "Скопировать текст и обложку"}
          </Button>
        ) : (
          <Button size="lg" variant="secondary" className="w-full" onClick={() => router.push("/content")}>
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
    </div>
  );
}
