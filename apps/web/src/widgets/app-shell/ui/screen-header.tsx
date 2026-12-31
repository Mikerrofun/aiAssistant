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

const headerButtonClass =
  "border border-border/70 bg-card/85 text-foreground shadow-[0_4px_12px_-8px_rgba(8,18,38,0.45)] backdrop-blur hover:bg-card";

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
    <header className="relative z-20 grid flex-none grid-cols-[2.5rem_1fr_2.5rem] items-center gap-2 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
      <IconButton
        onClick={handleLeft}
        aria-label={root ? "Закрыть приложение" : "Назад"}
        variant="ghost"
        className={headerButtonClass}
      >
        {root ? (
          <X className="size-[18px]" aria-hidden="true" />
        ) : (
          <ChevronLeft className="size-5" aria-hidden="true" />
        )}
      </IconButton>

      <p className="pointer-events-none min-w-0 truncate text-center font-display text-[16px] font-extrabold tracking-[-0.02em] text-foreground">
        {APP_NAME}
      </p>

      <IconButton
        onClick={onOpenMenu}
        aria-label="Быстрые действия"
        variant="ghost"
        className={headerButtonClass}
      >
        <MoreHorizontal className="size-5" aria-hidden="true" />
      </IconButton>
    </header>
  );
}
