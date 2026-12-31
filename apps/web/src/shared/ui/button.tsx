import * as React from "react";
import { cn } from "@/shared/lib/cn";

export type ButtonVariant =
  | "primary"
  | "primary-soft"
  | "secondary"
  | "outline"
  | "ghost"
  | "danger"
  | "danger-soft";

export type ButtonSize = "sm" | "md" | "lg" | "icon" | "icon-sm";

const base =
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold outline-none transition-[background-color,transform,box-shadow,color] duration-200 ease-out focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-[0.96] disabled:pointer-events-none disabled:opacity-45";

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-primary text-primary-foreground shadow-[0_12px_26px_-14px_var(--primary),inset_0_1px_0_rgba(255,255,255,0.18)] hover:bg-primary/92",
  "primary-soft": "bg-primary-soft text-primary-soft-foreground hover:bg-primary-soft/75",
  secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/75",
  outline: "border border-border-strong bg-card text-foreground hover:bg-secondary/60",
  ghost: "text-muted-foreground hover:bg-secondary/70 hover:text-foreground",
  danger:
    "bg-destructive text-destructive-foreground shadow-[0_12px_26px_-14px_var(--destructive)] hover:bg-destructive/92",
  "danger-soft": "bg-destructive-soft text-destructive hover:bg-destructive-soft/75",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "h-9 px-3.5 text-[13px]",
  md: "h-11 px-4 text-sm",
  lg: "h-13 px-5 text-[15px]",
  icon: "size-10",
  "icon-sm": "size-9",
};

export function buttonStyles(options?: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}) {
  return cn(
    base,
    variantClasses[options?.variant ?? "primary"],
    sizeClasses[options?.size ?? "md"],
    options?.className,
  );
}

export interface ButtonProps extends React.ComponentProps<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  type = "button",
  ...props
}: ButtonProps) {
  return <button type={type} className={buttonStyles({ variant, size, className })} {...props} />;
}
