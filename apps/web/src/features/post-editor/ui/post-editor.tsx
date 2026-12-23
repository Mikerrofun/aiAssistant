"use client";

import { Check } from "lucide-react";
import { formatDateTime } from "@/shared/lib/date";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";
import { usePostEditor } from "../model/use-post-editor";
import { PostActions } from "./post-actions";
import { PostCoverCard } from "./post-cover-card";
import { PostRevisionCard } from "./post-revision-card";
import { PostTextCard } from "./post-text-card";

export function PostEditor({ postId }: { postId: string }) {
  const editor = usePostEditor(postId);
  const { post, approved, editable } = editor;

  if (!post) return null;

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

        <PostTextCard
          post={post}
          editable={editable}
          editing={editor.editing}
          draftText={editor.draftText}
          revising={editor.revising}
          onStartEdit={editor.startEdit}
          onChangeDraft={editor.setDraftText}
          onSave={editor.saveText}
          onCancelEdit={editor.cancelEdit}
          onRevise={editor.revise}
        />

        <PostCoverCard
          imageUrl={post.imageUrl}
          title={post.title}
          imageVersion={post.imageVersion}
          editable={editable}
          imageBusy={editor.imageBusy}
          onRegenerate={editor.handleRegenerateImage}
        />

        {editable ? (
          <PostRevisionCard
            remark={editor.remark}
            revising={editor.revising}
            revisionNotice={editor.revisionNotice}
            onChangeRemark={editor.changeRemark}
            onSubmit={editor.submitRemark}
          />
        ) : null}
      </div>

      <PostActions
        editable={editable}
        approved={approved}
        copied={editor.copied}
        copyFailed={editor.copyFailed}
        onApprove={editor.approve}
        onCopy={editor.copy}
        onReject={editor.reject}
        onBack={editor.goBack}
      />
    </div>
  );
}
