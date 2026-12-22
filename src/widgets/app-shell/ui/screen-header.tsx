"use client";

import { usePathname, useRouter } from "next/navigation";
import { ChevronLeft, MoreHorizontal, X } from "lucide-react";
import { APP_NAME } from "@/shared/config/app";
import { getBackFallback, isRootRoute } from "@/shared/config/navigation";

type TelegramGlobal = Window & {
  Telegram?: { WebApp?: { close?: () => void } };
};

export function ScreenHeader({ onOpenMenu }: { onOpenMenu: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const root = isRootRoute(pathname);

  const handleLeft = () => {
    if (root) {
      const webApp = (window as TelegramGlobal).Telegram?.WebApp;
      if (webApp?.close) {
        webApp.close();
      } else if (pathname !== "/") {
        router.push("/");
      }
      return;
    }

    if (window.history.length > 1) {
      router.back();
    } else {
      router.push(getBackFallback(pathname));
    }
  };

  return (
    <header className="relative flex flex-none items-center justify-between border-b border-border/80 bg-card px-4 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))]">
      <button
        type="button"
        onClick={handleLeft}
        aria-label={root ? "Закрыть приложение" : "Назад"}
        className="flex size-9 items-center justify-center rounded-full bg-secondary text-foreground outline-none transition-colors hover:bg-secondary/70 focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        {root ? (
          <X className="size-[18px]" aria-hidden="true" />
        ) : (
          <ChevronLeft className="size-5" aria-hidden="true" />
        )}
      </button>

      <p className="pointer-events-none absolute left-1/2 top-1/2 max-w-[60%] -translate-x-1/2 -translate-y-1/2 truncate font-display text-[15px] font-bold tracking-[-0.01em] text-foreground">
        {APP_NAME}
      </p>

      <button
        type="button"
        onClick={onOpenMenu}
        aria-label="Быстрые действия"
        className="flex size-9 items-center justify-center rounded-full bg-secondary text-foreground outline-none transition-colors hover:bg-secondary/70 focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <MoreHorizontal className="size-5" aria-hidden="true" />
      </button>
    </header>
  );
}
