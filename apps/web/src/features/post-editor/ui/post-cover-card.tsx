"use client";

import Image from "next/image";
import { ImageIcon, Loader2, RefreshCw } from "lucide-react";
import { Card } from "@/shared/ui/card";

export function PostCoverCard({
  imageUrl,
  title,
  imageVersion,
  editable,
  imageBusy,
  onRegenerate,
}: {
  imageUrl: string;
  title: string;
  imageVersion: number;
  editable: boolean;
  imageBusy: boolean;
  onRegenerate: () => void;
}) {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-4 pt-4">
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
          Изображение
        </p>
        {editable && imageUrl ? (
          <button
            type="button"
            onClick={onRegenerate}
            disabled={imageBusy}
            className="inline-flex items-center gap-1.5 rounded text-[13px] font-semibold text-primary outline-none transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50"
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
        {imageUrl ? (
          <Image
            key={imageUrl}
            src={imageUrl}
            alt={`Обложка поста «${title}»`}
            fill
            sizes="(max-width: 430px) 100vw, 430px"
            className="animate-fade-in object-cover"
          />
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-2 text-muted-foreground">
            <ImageIcon className="size-6" aria-hidden="true" />
            <span className="text-[13px] font-medium">Обложка появится после генерации</span>
          </div>
        )}
        {imageBusy ? (
          <div className="absolute inset-0 flex items-center justify-center bg-backdrop/45 text-[13px] font-semibold text-primary-foreground backdrop-blur-[1px]">
            <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
            Новая обложка…
          </div>
        ) : null}
      </div>
      <p className="px-4 pb-4 text-[12px] text-muted-foreground">
        Версия обложки {imageVersion}
      </p>
    </Card>
  );
}
