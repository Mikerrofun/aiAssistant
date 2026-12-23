"use client";

import Link from "next/link";
import { ArrowRight, Mic } from "lucide-react";
import { cn } from "@/shared/lib/cn";

export function DictationCta({
  href = "/voice",
  title = "Надиктовать текст",
  subtitle = "Голосом или текстом — итоговый транскрипт",
  className,
}: {
  href?: string;
  title?: string;
  subtitle?: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "group flex items-center gap-3.5 rounded-[22px] bg-primary px-4 py-4 text-primary-foreground shadow-[0_18px_36px_-18px_var(--primary)] outline-none transition-transform duration-200 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-[0.99]",
        className,
      )}
    >
      <span className="relative flex size-11 shrink-0 items-center justify-center rounded-full bg-primary-foreground/15">
        <Mic className="size-5 transition-transform duration-300 group-hover:scale-110" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-display text-[17px] font-bold tracking-[-0.01em]">{title}</span>
        <span className="mt-0.5 block text-[13px] text-primary-foreground/75">{subtitle}</span>
      </span>
      <ArrowRight
        className="size-5 shrink-0 text-primary-foreground/80 transition-transform duration-300 group-hover:translate-x-1"
        aria-hidden="true"
      />
    </Link>
  );
}
