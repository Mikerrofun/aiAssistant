"use client";

import type { MouseEvent } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Settings2, Sparkles, Terminal } from "lucide-react";
import { useAssistantRunStore } from "@/entities/assistant-run/model/store";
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
      <nav aria-label="Быстрые действия" className="space-y-2">
        {QUICK_LINKS.map((item, index) => (
          <Link
            key={item.href}
            href={item.href}
            onClick={(event) => handleLinkClick(event, item.href)}
            style={revealDelay(index, 50)}
            className="reveal-item flex items-center gap-3 rounded-xl border border-border px-4 py-3 outline-none transition-colors hover:bg-secondary/45 focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <IconTile tone="primary" size="sm">
              {item.icon}
            </IconTile>
            <span className="text-[15px] font-semibold text-foreground">{item.label}</span>
          </Link>
        ))}
      </nav>
    </Sheet>
  );
}
