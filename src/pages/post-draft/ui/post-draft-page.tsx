"use client";

import Link from "next/link";
import { FileText } from "lucide-react";
import { useMarketingStore } from "@/entities/marketing/model/store";
import { PostEditor } from "@/features/post-editor/ui/post-editor";
import { buttonStyles } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { PageHeading } from "@/shared/ui/page-heading";

export function PostDraftPage({ postId }: { postId: string }) {
  const post = useMarketingStore((state) =>
    state.posts.find((item) => item.id === postId),
  );

  if (!post) {
    return (
      <div className="space-y-5 pb-6 pt-5">
        <PageHeading title="Публикация не найдена" />
        <EmptyState
          icon={<FileText />}
          title="Не удалось открыть публикацию"
          description="Возможно, черновик был отклонён или ссылка устарела."
          action={
            <Link href="/content" className={buttonStyles({ size: "sm" })}>
              К контенту
            </Link>
          }
        />
      </div>
    );
  }

  return <PostEditor postId={postId} />;
}
