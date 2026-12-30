"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  hasProcessingRuns,
  runCancelRecordingHandler,
  useAssistantRunStore,
} from "@/entities/assistant-run/model/store";
import { useAuditStore } from "@/entities/audit/model/store";
import { useBillingStore } from "@/entities/billing/model/store";
import { useProjectStore } from "@/entities/project/model/store";
import { useTaskStore } from "@/entities/task/model/store";
import { isFocusedRoute } from "@/shared/config/navigation";
import { Button } from "@/shared/ui/button";
import { Sheet } from "@/shared/ui/sheet";
import { BottomNav } from "./bottom-nav";
import { QuickActionsSheet } from "./quick-actions-sheet";
import { ScreenHeader } from "./screen-header";

const POLL_INTERVAL_MS = 900;

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/agent";
  const router = useRouter();
  const mainRef = useRef<HTMLElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const runs = useAssistantRunStore((state) => state.runs);
  const syncActiveOnBoot = useAssistantRunStore((state) => state.syncActiveOnBoot);
  const pollProcessingRuns = useAssistantRunStore((state) => state.pollProcessingRuns);
  const syncBilling = useBillingStore((state) => state.syncBilling);
  const syncAssistantRuns = useAuditStore((state) => state.syncAssistantRuns);
  const syncTasks = useTaskStore((state) => state.syncTasks);
  const syncProjects = useProjectStore((state) => state.syncProjects);
  const setAgentActive = useAssistantRunStore((state) => state.setAgentActive);
  const pendingNavigationHref = useAssistantRunStore((state) => state.pendingNavigationHref);
  const clearPendingNavigation = useAssistantRunStore((state) => state.clearPendingNavigation);
  const setRecordingActive = useAssistantRunStore((state) => state.setRecordingActive);

  const isProcessing = hasProcessingRuns(runs);

  useEffect(() => {
    void syncActiveOnBoot();
    void syncBilling();
    void syncAssistantRuns();
  }, [syncActiveOnBoot, syncBilling, syncAssistantRuns]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void syncTasks({ force: true });
        void syncProjects({ force: true });
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [syncTasks, syncProjects]);

  useEffect(() => {
    setAgentActive(pathname === "/agent");
  }, [pathname, setAgentActive]);

  useEffect(() => {
    if (!isProcessing) return;
    const timer = window.setInterval(() => {
      void pollProcessingRuns();
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isProcessing, pollProcessingRuns]);

  useEffect(() => {
    setMenuOpen(false);
    mainRef.current?.scrollTo({ top: 0 });
  }, [pathname]);

  const showNav = !isFocusedRoute(pathname);

  const handleConfirmLeave = () => {
    const target = pendingNavigationHref;
    runCancelRecordingHandler();
    setRecordingActive(false);
    clearPendingNavigation();
    if (target) {
      if (target === "__BACK__") {
        router.back();
      } else {
        router.push(target);
      }
    }
  };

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

        <Sheet
          open={pendingNavigationHref !== null}
          onClose={clearPendingNavigation}
          title="Завершить запись?"
          description="Аудиозапись ещё не отправлена. Если перейти на другой экран сейчас, она будет потеряна."
        >
          <div className="flex flex-col gap-2.5">
            <Button variant="danger" size="lg" className="w-full" onClick={handleConfirmLeave}>
              Да, завершить и перейти
            </Button>
            <Button variant="outline" size="lg" className="w-full" onClick={clearPendingNavigation}>
              Нет, продолжить запись
            </Button>
          </div>
        </Sheet>
      </div>
    </div>
  );
}
