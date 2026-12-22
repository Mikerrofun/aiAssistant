"use client";

import type { ReactNode } from "react";
import { Link2, PenLine, Sparkles } from "lucide-react";
import { IconTile } from "@/shared/ui/icon-tile";
import { OptionCard } from "@/shared/ui/option-card";
import type { GenerateMode } from "../model/types";

const MODES: { value: GenerateMode; title: string; description: string; icon: ReactNode }[] = [
  {
    value: "SOURCES",
    title: "Собрать из источников",
    description: "Выбрать одну из идей, которые ИИ собрал в подключённых каналах",
    icon: <Sparkles />,
  },
  {
    value: "LINK",
    title: "Статья или ссылка",
    description: "Вставить ссылку на публикацию — возьмём содержимое за основу",
    icon: <Link2 />,
  },
  {
    value: "OWN",
    title: "Свои материалы",
    description: "Тезисы, факты или заготовка текста",
    icon: <PenLine />,
  },
];

export function GenerateModePicker({
  mode,
  onSelect,
}: {
  mode: GenerateMode;
  onSelect: (mode: GenerateMode) => void;
}) {
  return (
    <div role="radiogroup" aria-label="Источник материала" className="space-y-2.5">
      {MODES.map((item) => {
        const active = mode === item.value;
        return (
          <OptionCard
            key={item.value}
            selected={active}
            onSelect={() => onSelect(item.value)}
            title={item.title}
            description={item.description}
            leading={
              <IconTile tone={active ? "primary" : "neutral"}>{item.icon}</IconTile>
            }
          />
        );
      })}
    </div>
  );
}
