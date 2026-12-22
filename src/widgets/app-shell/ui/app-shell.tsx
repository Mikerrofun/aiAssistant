"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { installMockData } from "@/mock";
import { isFocusedRoute } from "@/shared/config/navigation";
import { BottomNav } from "./bottom-nav";
import { QuickActionsSheet } from "./quick-actions-sheet";
import { ScreenHeader } from "./screen-header";

installMockData();

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  const mainRef = useRef<HTMLElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
    mainRef.current?.scrollTo({ top: 0 });
  }, [pathname]);

  const showNav = !isFocusedRoute(pathname);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-muted sm:p-4">
      <div className="relative flex h-dvh w-full max-w-[430px] flex-col overflow-hidden bg-background sm:h-[calc(100dvh-2rem)] sm:max-h-[920px] sm:rounded-[2.25rem] sm:border sm:border-border sm:shadow-[0_28px_80px_-32px_rgba(13,21,38,0.45)]">
        <ScreenHeader onOpenMenu={() => setMenuOpen(true)} />
        <main
          key={pathname}
          ref={mainRef}
          className="animate-page-in flex-1 overflow-y-auto overscroll-contain px-4"
        >
          {children}
        </main>
        {showNav ? <BottomNav /> : null}
        <QuickActionsSheet open={menuOpen} onClose={() => setMenuOpen(false)} />
      </div>
    </div>
  );
}
