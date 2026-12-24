"use client";

import { usePathname, useRouter } from "next/navigation";
import { ChevronLeft, MoreHorizontal, X } from "lucide-react";
import { useAssistantRunStore } from "@/entities/assistant-run/model/store";
import { APP_NAME } from "@/shared/config/app";
import { getBackFallback, isRootRoute } from "@/shared/config/navigation";
import { IconButton } from "@/shared/ui/icon-button";

type TelegramGlobal = Window & {
  Telegram?: { WebApp?: { close?: () => void } };
};

export function ScreenHeader({ onOpenMenu }: { onOpenMenu: () => void }) {
  const pathname = usePathname() ?? "/agent";
  const router = useRouter();
  const requestNavigation = useAssistantRunStore((state) => state.requestNavigation);
  const root = isRootRoute(pathname);

  const handleLeft = () => {
    if (root) {
      const webApp = (window as TelegramGlobal).Telegram?.WebApp;
      if (webApp?.close) {
        if (!requestNavigation("/agent")) return;
        webApp.close();
      } else if (pathname !== "/agent") {
        if (requestNavigation("/agent")) {
          router.push("/agent");
        }
      }
      return;
    }

    if (window.history.length > 1) {
      if (requestNavigation("__BACK__")) {
        router.back();
      }
    } else {
      const fallback = getBackFallback(pathname);
      if (requestNavigation(fallback)) {
        router.push(fallback);
      }
    }
  };

  return (
    <header className="relative flex flex-none items-center justify-between border-b border-border/80 bg-card px-4 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))]">
      <IconButton onClick={handleLeft} aria-label={root ? "Закрыть приложение" : "Назад"}>
        {root ? (
          <X className="size-[18px]" aria-hidden="true" />
        ) : (
          <ChevronLeft className="size-5" aria-hidden="true" />
        )}
      </IconButton>

      <p className="pointer-events-none absolute left-1/2 top-1/2 max-w-[60%] -translate-x-1/2 -translate-y-1/2 truncate font-display text-[15px] font-bold tracking-[-0.01em] text-foreground">
        {APP_NAME}
      </p>

      <IconButton onClick={onOpenMenu} aria-label="Быстрые действия">
        <MoreHorizontal className="size-5" aria-hidden="true" />
      </IconButton>
    </header>
  );
}
