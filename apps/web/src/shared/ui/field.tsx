import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/shared/lib/cn";

const controlBase =
  "w-full rounded-2xl border bg-card text-[15px] text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/70 focus:border-primary focus:ring-2 focus:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-60";

function controlBorder(invalid?: boolean) {
  return invalid ? "border-destructive focus:border-destructive focus:ring-destructive/15" : "border-border-strong";
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  optional,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  error?: string;
  optional?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label
        htmlFor={htmlFor}
        className="flex items-baseline gap-1.5 text-[13px] font-medium text-muted-foreground"
      >
        <span>{label}</span>
        {optional ? <span className="text-[12px] font-normal text-muted-foreground/70">· необязательно</span> : null}
      </label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} role="alert" className="text-[12px] font-medium text-destructive">
          {error}
        </p>
      ) : null}
      {!error && hint ? (
        <p id={`${htmlFor}-hint`} className="text-[12px] leading-relaxed text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface InputProps extends React.ComponentProps<"input"> {
  invalid?: boolean;
  leadingIcon?: React.ReactNode;
  trailing?: React.ReactNode;
}

export function Input({ invalid, leadingIcon, trailing, className, ...props }: InputProps) {
  if (!leadingIcon && !trailing) {
    return (
      <input
        aria-invalid={invalid || undefined}
        className={cn("h-12 px-3.5", controlBase, controlBorder(invalid), className)}
        {...props}
      />
    );
  }

  return (
    <div className="relative">
      {leadingIcon ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-muted-foreground [&>svg]:size-4.5"
        >
          {leadingIcon}
        </span>
      ) : null}
      <input
        aria-invalid={invalid || undefined}
        className={cn(
          "h-12",
          controlBase,
          controlBorder(invalid),
          leadingIcon ? "pl-11" : "pl-4",
          trailing ? "pr-11" : "pr-4",
          className,
        )}
        {...props}
      />
      {trailing ? (
        <span className="absolute inset-y-0 right-2 flex items-center">{trailing}</span>
      ) : null}
    </div>
  );
}

export interface TextareaProps extends React.ComponentProps<"textarea"> {
  invalid?: boolean;
}

export function Textarea({ invalid, className, ...props }: TextareaProps) {
  return (
    <textarea
      aria-invalid={invalid || undefined}
      className={cn("min-h-24 resize-y rounded-2xl px-4 py-3 leading-relaxed", controlBase, controlBorder(invalid), className)}
      {...props}
    />
  );
}

export interface SelectProps extends React.ComponentProps<"select"> {
  invalid?: boolean;
  leadingIcon?: React.ReactNode;
}

export function Select({ invalid, leadingIcon, className, children, ...props }: SelectProps) {
  return (
    <div className="relative">
      {leadingIcon ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-muted-foreground [&>svg]:size-4.5"
        >
          {leadingIcon}
        </span>
      ) : null}
      <select
        aria-invalid={invalid || undefined}
        className={cn(
          "h-12 cursor-pointer appearance-none rounded-2xl pr-10",
          controlBase,
          controlBorder(invalid),
          leadingIcon ? "pl-11" : "pl-4",
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
}
