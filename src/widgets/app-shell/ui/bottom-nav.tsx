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
  const pathname = usePathname();

  return (
    <nav
      aria-label="Основная навигация"
      className="flex flex-none items-stretch justify-between border-t border-border/80 bg-card/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur"
    >
      {NAV_TABS.map((tab) => {
        const Icon = ICONS[tab.icon];
        const active = isTabActive(pathname, tab.href);

        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className="group flex flex-1 flex-col items-center gap-1 rounded-xl py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <span
              className={cn(
                "flex h-8 w-12 items-center justify-center rounded-xl transition-colors",
                active
                  ? "bg-primary-soft text-primary"
                  : "text-muted-foreground group-hover:bg-secondary/60 group-hover:text-foreground",
              )}
            >
              <Icon className="size-5" strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
            </span>
            <span
              className={cn(
                "text-[11px] leading-none tracking-tight",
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
