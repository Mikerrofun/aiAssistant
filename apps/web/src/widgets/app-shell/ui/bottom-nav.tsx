"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, Folder, Home, PenLine, SlidersHorizontal } from "lucide-react";
import { NAV_TABS, isTabActive } from "@/shared/config/navigation";
import { cn } from "@/shared/lib/cn";

const ICONS = {
  home: Home,
  projects: Folder,
  summary: CalendarDays,
  content: PenLine,
  settings: SlidersHorizontal,
};

export function BottomNav() {
  const pathname = usePathname() ?? "/";
  const activeIndex = NAV_TABS.findIndex((tab) => isTabActive(pathname, tab.href));
  const tabCount = NAV_TABS.length;

  return (
    <nav
      aria-label="Основная навигация"
      className="relative flex flex-none items-stretch justify-between border-t border-border/80 bg-card/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur"
    >
      {activeIndex >= 0 ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1.5 h-8 w-12 rounded-xl bg-primary-soft transition-[left] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            left: `calc(0.5rem + (100% - 1rem) * ${activeIndex} / ${tabCount} + ((100% - 1rem) / ${tabCount} - 3rem) / 2)`,
          }}
        />
      ) : null}
      {NAV_TABS.map((tab) => {
        const Icon = ICONS[tab.icon];
        const active = isTabActive(pathname, tab.href);

        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className="group relative z-10 flex flex-1 flex-col items-center gap-1 rounded-xl py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <span
              className={cn(
                "flex h-8 w-12 items-center justify-center rounded-xl transition-colors duration-200",
                active
                  ? "text-primary"
                  : "text-muted-foreground group-hover:text-foreground group-active:scale-95",
              )}
            >
              <Icon
                className={cn("size-5 transition-transform duration-200", active && "animate-nav-pop")}
                strokeWidth={active ? 2.2 : 1.8}
                aria-hidden="true"
              />
            </span>
            <span
              className={cn(
                "text-[11px] leading-none tracking-tight transition-colors duration-200",
                active ? "font-bold text-primary" : "font-medium text-muted-foreground",
              )}
            >
              {tab.label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
