import * as React from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { IconTile, type IconTileTone } from "./icon-tile";

export function ListRow({
  icon,
  iconTone = "primary",
  title,
  subtitle,
  value,
  href,
  onClick,
  trailing,
  showChevron,
  className,
  style,
}: {
  icon?: React.ReactNode;
  iconTone?: IconTileTone;
  title: string;
  subtitle?: string;
  value?: string;
  href?: string;
  onClick?: () => void;
  trailing?: React.ReactNode;
  showChevron?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const interactive = Boolean(href || onClick);
  const withChevron = showChevron ?? (interactive && !trailing);

  const content = (
    <>
      {icon ? <IconTile tone={iconTone}>{icon}</IconTile> : null}
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-snug text-foreground">{title}</span>
        {subtitle ? (
          <span className="mt-0.5 block text-[13px] leading-relaxed text-muted-foreground">{subtitle}</span>
        ) : null}
      </span>
      {value ? <span className="shrink-0 text-[13px] font-medium text-muted-foreground">{value}</span> : null}
      {trailing}
      {withChevron ? (
        <ChevronRight
          className="size-4.5 shrink-0 text-muted-foreground/60 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-primary"
          aria-hidden="true"
        />
      ) : null}
    </>
  );

  const base =
    "group flex w-full items-center gap-3 px-4 py-4 text-left outline-none transition-colors duration-200 focus-visible:bg-secondary/55 active:bg-secondary/50";

  if (href) {
    return (
      <Link href={href} style={style} className={cn(base, "hover:bg-secondary/45", className)}>
        {content}
      </Link>
    );
  }

  if (onClick) {
    return (
      <button type="button" onClick={onClick} style={style} className={cn(base, "hover:bg-secondary/45", className)}>
        {content}
      </button>
    );
  }

  return (
    <div style={style} className={cn(base, className)}>
      {content}
    </div>
  );
}
