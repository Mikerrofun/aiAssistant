import * as React from "react";
import { cn } from "@/shared/lib/cn";

export type IconButtonVariant = "secondary" | "ghost" | "primary-soft";
export type IconButtonSize = "sm" | "md" | "lg";

const variantClasses: Record<IconButtonVariant, string> = {
  secondary: "bg-secondary text-foreground hover:bg-secondary/70",
  ghost: "text-muted-foreground hover:bg-secondary/70 hover:text-foreground",
  "primary-soft": "bg-primary-soft text-primary hover:bg-primary-soft/75",
};

const sizeClasses: Record<IconButtonSize, string> = {
  sm: "size-9",
  md: "size-10",
  lg: "size-11",
};

export interface IconButtonProps extends React.ComponentProps<"button"> {
  variant?: IconButtonVariant;
  size?: IconButtonSize;
}

export function IconButton({
  variant = "secondary",
  size = "md",
  className,
  type = "button",
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full outline-none transition-[background-color,color,transform] duration-150 active:scale-95 focus-visible:ring-2 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-45",
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    />
  );
}
