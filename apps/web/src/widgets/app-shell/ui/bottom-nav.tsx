"use client";

import { useSyncExternalStore, type MouseEvent } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, Folder, PenLine, SlidersHorizontal, Sparkles } from "lucide-react";
import { hasProcessingRuns, useAssistantRunStore } from "@/entities/assistant-run/model/store";
import { NAV_TABS, isTabActive } from "@/shared/config/navigation";
import { cn } from "@/shared/lib/cn";

const ICONS = {
  agent: Sparkles,
  projects: Folder,
  tasks: CalendarDays,
  content: PenLine,
  settings: SlidersHorizontal,
};

const subscribeNoop = () => () => {};

export function BottomNav() {
  const isClient = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  const pathname = usePathname() ?? "/agent";
  const runs = useAssistantRunStore((state) => state.runs);
  const hasUnread = useAssistantRunStore((state) => state.hasUnread);
  const requestNavigation = useAssistantRunStore((state) => state.requestNavigation);

  const isProcessing = isClient && hasProcessingRuns(runs);
  const showAgentDot = isClient && (isProcessing || hasUnread);

  const handleTabClick = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (isTabActive(pathname, href)) return;
    if (!requestNavigation(href)) {
      event.preventDefault();
    }
  };

  return (
    <div className="relative z-20 flex-none px-3 pb-[max(0.6rem,env(safe-area-inset-bottom))]">
      <nav
        aria-label="Основная навигация"
        className="animate-dock-in grid grid-cols-5 items-end gap-0.5 rounded-[2rem] border border-border/70 bg-card/90 px-1.5 pb-2 pt-2 shadow-[0_20px_45px_-24px_rgba(8,18,38,0.55),inset_0_1px_0_rgba(255,255,255,0.8)] backdrop-blur-xl"
      >
        {NAV_TABS.map((tab) => {
          const Icon = ICONS[tab.icon];
          const active = isTabActive(pathname, tab.href);
          const showDot = tab.icon === "agent" && showAgentDot && !active;

          if (tab.icon === "agent") {
            return (
              <Link
                key={tab.href}
                href={tab.href}
                onClick={(event) => handleTabClick(event, tab.href)}
                aria-current={active ? "page" : undefined}
                className="group relative -mt-7 flex flex-col items-center gap-1.5 rounded-2xl pb-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                <span
                  className={cn(
                    "relative flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[0_14px_28px_-12px_var(--primary),inset_0_1px_0_rgba(255,255,255,0.22)] transition-[transform,box-shadow] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-0.5 group-active:scale-95",
                    active && "ring-4 ring-primary/15",
                  )}
                >
                  <Icon
                    className={cn("size-6 transition-transform duration-300", active && "scale-105")}
                    strokeWidth={active ? 2.2 : 1.9}
                    aria-hidden="true"
                  />
                  {showDot ? (
                    <span
                      aria-label={isProcessing ? "Идёт обработка" : "Есть новый результат"}
                      className={cn(
                        "absolute right-0.5 top-0.5 size-2.5 rounded-full bg-success ring-2 ring-card",
                        isProcessing && "animate-pulse",
                      )}
                    />
                  ) : null}
                </span>
                <span
                  className={cn(
                    "text-[10.5px] leading-none tracking-tight transition-colors duration-200",
                    active ? "font-bold text-primary" : "font-semibold text-muted-foreground",
                  )}
                >
                  {tab.label}
                </span>
              </Link>
            );
          }

          return (
            <Link
              key={tab.href}
              href={tab.href}
              onClick={(event) => handleTabClick(event, tab.href)}
              aria-current={active ? "page" : undefined}
              className="group flex flex-col items-center gap-1.5 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <span
                className={cn(
                  "flex h-10 w-full items-center justify-center rounded-2xl transition-[background-color,color,transform] duration-200 ease-out",
                  active
                    ? "bg-primary-soft text-primary"
                    : "text-muted-foreground group-hover:bg-secondary/70 group-hover:text-foreground group-active:scale-95",
                )}
              >
                <Icon
                  className={cn("size-[21px] transition-transform duration-200", active && "animate-nav-pop")}
                  strokeWidth={active ? 2.2 : 1.8}
                  aria-hidden="true"
                />
              </span>
              <span
                className={cn(
                  "text-[10.5px] leading-none tracking-tight transition-colors duration-200",
                  active ? "font-bold text-primary" : "font-medium text-muted-foreground",
                )}
              >
                {tab.label}
              </span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
