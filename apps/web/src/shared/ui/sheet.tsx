"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/shared/lib/cn";

const EXIT_DURATION_MS = 220;

export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setClosing(false);
      return;
    }
    if (!mounted) return;

    setClosing(true);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setClosing(false);
    }, EXIT_DURATION_MS);

    return () => window.clearTimeout(timer);
  }, [open, mounted]);

  useEffect(() => {
    if (!open) return;

    if (bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    document.addEventListener("keydown", onKeyDown);
    panelRef.current?.focus({ preventScroll: true });

    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!mounted || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center" aria-hidden={closing || undefined}>
      <button
        type="button"
        aria-label="Закрыть"
        onClick={onClose}
        className={cn(
          "absolute inset-0 cursor-default bg-backdrop/55 backdrop-blur-[3px]",
          closing ? "animate-fade-out" : "animate-fade-in",
        )}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          "relative z-10 flex max-h-[85dvh] w-full max-w-[430px] flex-col rounded-t-[2rem] border border-border/70 bg-card shadow-[0_-30px_70px_-32px_rgba(8,18,38,0.55)] outline-none sm:mb-5 sm:max-h-[min(86dvh,760px)] sm:rounded-[2rem]",
          closing ? "animate-sheet-out" : "animate-sheet-in",
        )}
      >
        <div className="mx-auto mt-2.5 h-1.5 w-11 shrink-0 rounded-full bg-border-strong/80" aria-hidden="true" />
        <div className="flex shrink-0 items-start justify-between gap-3 px-5 pb-2 pt-4">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-[19px] font-extrabold tracking-[-0.02em] text-foreground">
              {title}
            </h2>
            {description ? (
              <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground text-pretty">{description}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground outline-none transition-[background-color,color,transform] duration-150 hover:text-foreground active:scale-95 focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <X className="size-4.5" aria-hidden="true" />
          </button>
        </div>
        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6 pt-2">
          {children}
        </div>
        {footer ? (
          <div className="shrink-0 border-t border-border/70 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">
            {footer}
          </div>
        ) : (
          <div className="h-[max(1.25rem,env(safe-area-inset-bottom))] shrink-0" aria-hidden="true" />
        )}
      </div>
    </div>,
    document.body,
  );
}
