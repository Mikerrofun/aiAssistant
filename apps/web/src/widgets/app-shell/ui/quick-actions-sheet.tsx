"use client";

import type { MouseEvent } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, Settings2, Sparkles, Terminal } from "lucide-react";
import { useAssistantRunStore } from "@/entities/assistant-run/model/store";
import { cn } from "@/shared/lib/cn";
import { revealDelay } from "@/shared/lib/motion";
import { IconTile } from "@/shared/ui/icon-tile";
import { Sheet } from "@/shared/ui/sheet";

const QUICK_LINKS = [
  { href: "/agent", label: "Агент", icon: <Sparkles /> },
  { href: "/settings", label: "Настройки", icon: <Settings2 /> },
  { href: "/settings/bot-commands", label: "Команды бота", icon: <Terminal /> },
];

export function QuickActionsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = usePathname() ?? "/agent";
  const requestNavigation = useAssistantRunStore((state) => state.requestNavigation);

  const handleLinkClick = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    onClose();
    if (pathname === href) return;
    if (!requestNavigation(href)) {
      event.preventDefault();
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Быстрые действия"
      description="Переход к основным разделам ассистента."
    >
      <nav aria-label="Быстрые действия" className="space-y-2.5">
        {QUICK_LINKS.map((item, index) => {
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              onClick={(event) => handleLinkClick(event, item.href)}
              style={revealDelay(index, 55)}
              className={cn(
                "reveal-item group flex items-center gap-3 rounded-2xl border px-3.5 py-3 outline-none transition-[background-color,border-color,transform] duration-200 active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-ring/40",
                active
                  ? "border-primary/25 bg-primary-soft/70"
                  : "border-border bg-background/50 hover:border-border-strong hover:bg-secondary/50",
              )}
            >
              <IconTile tone={active ? "primary" : "outline"} size="md">
                {item.icon}
              </IconTile>
              <span
                className={cn(
                  "min-w-0 flex-1 text-[15px] font-semibold",
                  active ? "text-primary-soft-foreground" : "text-foreground",
                )}
              >
                {item.label}
              </span>
              <ChevronRight
                className="size-4.5 shrink-0 text-muted-foreground/70 transition-transform duration-200 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </Link>
          );
        })}
      </nav>
    </Sheet>
  );
}
