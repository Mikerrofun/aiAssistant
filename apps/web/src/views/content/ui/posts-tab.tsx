import Link from "next/link";
import { PenLine, Plus } from "lucide-react";
import type { Post } from "@/entities/marketing/model/types";
import { PostCard } from "@/entities/marketing/ui/post-card";
import { revealDelay } from "@/shared/lib/motion";
import { buttonStyles } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { InfoNote } from "@/shared/ui/info-note";
import { SectionHeader } from "@/shared/ui/section-header";

export function PostsTab({
  posts,
  variant,
}: {
  posts: Post[];
  variant: "drafts" | "approved";
}) {
  const approved = variant === "approved";

  return (
    <section className="space-y-3">
      <SectionHeader
        title={approved ? "Утверждённые материалы" : "Черновики"}
        subtitle={
          approved
            ? "Посты, одобренные вами. Автоматической публикации в каналы нет."
            : "Тексты и обложки, которые ждут вашей проверки и утверждения."
        }
      />

      {approved ? (
        <InfoNote>
          Утверждённый пост остаётся в архиве материалов. Скопируйте текст и обложку из карточки
          и разместите публикацию вручную.
        </InfoNote>
      ) : null}

      {posts.length === 0 ? (
        approved ? (
          <EmptyState
            icon={<PenLine />}
            title="Утверждённых постов нет"
            description="Когда вы утвердите черновик, он появится в этом разделе."
          />
        ) : (
          <EmptyState
            icon={<PenLine />}
            title="Черновиков нет"
            description="Создайте публикацию из идеи, ссылки или своих материалов."
            action={
              <Link
                href="/content/generate"
                className={buttonStyles({ variant: "primary-soft", size: "sm" })}
              >
                <Plus className="size-4" aria-hidden="true" />
                Создать публикацию
              </Link>
            }
          />
        )
      ) : (
        <div className="space-y-2.5">
          {posts.map((post, index) => (
            <PostCard key={post.id} post={post} style={revealDelay(index)} />
          ))}
        </div>
      )}
    </section>
  );
}
