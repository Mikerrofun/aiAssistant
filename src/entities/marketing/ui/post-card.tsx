import type { CSSProperties } from "react";
import Image from "next/image";
import Link from "next/link";
import { ImageIcon } from "lucide-react";
import { Card } from "@/shared/ui/card";
import { Chip } from "@/shared/ui/chip";
import { formatDateTime } from "@/shared/lib/date";
import type { Post } from "../model/types";

export function PostCard({ post, style }: { post: Post; style?: CSSProperties }) {
  const approved = post.status === "APPROVED";

  return (
    <Link
      href={`/content/posts/${post.id}`}
      style={style}
      className="reveal-item group block rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      <Card className="overflow-hidden transition-[background-color,transform] duration-200 group-active:scale-[0.99] group-hover:bg-secondary/20">
        <div className="flex gap-3 p-3">
          <div className="relative h-[84px] w-[104px] shrink-0 overflow-hidden rounded-xl bg-secondary">
            {post.imageUrl ? (
              <Image
                src={post.imageUrl}
                alt=""
                fill
                sizes="104px"
                className="object-cover transition-transform duration-500 group-hover:scale-[1.05]"
              />
            ) : (
              <span className="flex size-full items-center justify-center text-muted-foreground">
                <ImageIcon className="size-5" aria-hidden="true" />
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1 py-0.5">
            <div className="flex items-center gap-2">
              <Chip tone={approved ? "success" : "primary"}>
                {approved ? "Утверждён" : "Черновик"}
              </Chip>
              <span className="text-[12px] font-medium text-muted-foreground">
                версия {post.versions.length}
              </span>
            </div>
            <p className="mt-1.5 line-clamp-2 font-display text-[14px] font-bold leading-snug tracking-[-0.01em] text-foreground">
              {post.title}
            </p>
            <p className="mt-1.5 text-[12px] text-muted-foreground">{formatDateTime(post.updatedAt)}</p>
          </div>
        </div>
      </Card>
    </Link>
  );
}
