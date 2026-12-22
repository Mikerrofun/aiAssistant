"use client";

import { useState } from "react";
import Link from "next/link";
import { History } from "lucide-react";
import { useMarketingStore } from "@/entities/marketing/model/store";
import { formatDateTime } from "@/shared/lib/date";
import { revealDelay } from "@/shared/lib/motion";
import { cn } from "@/shared/lib/cn";
import { buttonStyles } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Chip } from "@/shared/ui/chip";
import { EmptyState } from "@/shared/ui/empty-state";
import { PageHeading } from "@/shared/ui/page-heading";

export function PostVersionsPage({ postId }: { postId: string }) {
  const post = useMarketingStore((state) =>
    state.posts.find((item) => item.id === postId),
  );

  const latestVersionId = post?.versions[post.versions.length - 1]?.id ?? null;
  const [expandedId, setExpandedId] = useState<string | null>(latestVersionId);

  if (!post) {
    return (
      <div className="space-y-5 pb-6 pt-5">
        <PageHeading title="История версий" />
        <EmptyState
          icon={<History />}
          title="Публикация не найдена"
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

  const latestVersion = post.versions[post.versions.length - 1]?.version;
  const orderedVersions = post.versions.slice().sort((a, b) => b.version - a.version);

  return (
    <div className="space-y-4 pb-6 pt-5">
      <PageHeading title="История версий" description={`«${post.title}»`} />

      <p className="text-[13px] leading-relaxed text-muted-foreground">
        Каждая правка сохраняется отдельно — можно открыть любой вариант и сравнить с текущим.
      </p>

      <div className="space-y-3">
        {orderedVersions.map((version, index) => {
          const expanded = expandedId === version.id;
          const isCurrent = version.version === latestVersion;

          return (
            <Card key={version.id} style={revealDelay(index)} className="reveal-item p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Chip tone={isCurrent ? "primary" : "neutral"}>Версия {version.version}</Chip>
                  {isCurrent ? <Chip tone="success">Текущая</Chip> : null}
                </div>
                <span className="text-[12px] text-muted-foreground">
                  {formatDateTime(version.createdAt)}
                </span>
              </div>

              {version.note ? (
                <p className="mt-2.5 text-[13px] font-medium leading-relaxed text-primary-soft-foreground">
                  {version.note}
                </p>
              ) : null}

              <p
                className={cn(
                  "mt-2.5 whitespace-pre-line text-[14px] leading-[1.65] text-foreground text-pretty",
                  !expanded && "line-clamp-4",
                )}
              >
                {version.text}
              </p>

              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setExpandedId(expanded ? null : version.id)}
                className="mt-3 rounded text-[13px] font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                {expanded ? "Свернуть" : "Показать полностью"}
              </button>
            </Card>
          );
        })}
      </div>

      <Link
        href={`/content/posts/${post.id}`}
        className={buttonStyles({ variant: "secondary", size: "lg", className: "w-full" })}
      >
        К публикации
      </Link>
    </div>
  );
}
