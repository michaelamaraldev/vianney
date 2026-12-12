import {
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { cn } from "../../lib/utils";
import type { BadgeTone } from "../../types/api";

type ButtonVariant = "primary" | "secondary" | "outline" | "danger";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  isLoading?: boolean;
  loadingText?: string;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-[#147E89] text-white hover:bg-[#0F6872] focus-visible:ring-[#147E89] shadow-[0_1px_2px_rgba(10,16,51,0.14)]",
  secondary:
    "bg-[#0A1033] text-white hover:bg-[#141D4D] focus-visible:ring-[#0A1033] shadow-[0_1px_2px_rgba(10,16,51,0.18)]",
  outline:
    "border border-slate-300 bg-white text-[#0A1033] hover:bg-slate-50 hover:border-slate-400 focus-visible:ring-[#147E89] shadow-[0_1px_2px_rgba(10,16,51,0.04)]",
  danger:
    "bg-red-700 text-white hover:bg-red-800 focus-visible:ring-red-600 shadow-[0_1px_2px_rgba(127,29,29,0.16)]",
};

export function Button({
  className,
  variant = "primary",
  isLoading = false,
  loadingText = "Aguarde...",
  disabled,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      disabled={disabled || isLoading}
      className={cn(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-5 py-2.5 text-base font-semibold transition-[transform,background-color,border-color,color,box-shadow] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 disabled:active:scale-100",
        BUTTON_VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {isLoading ? loadingText : children}
    </button>
  );
}

export function Input({
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-base text-[#0A1033] placeholder:text-slate-400 transition-[border-color,box-shadow,background-color] duration-150 focus:border-[#147E89] focus:outline-none focus:ring-2 focus:ring-[#147E89]/20 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500",
        className,
      )}
      {...props}
    />
  );
}

export function Select({
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-base text-[#0A1033] transition-[border-color,box-shadow,background-color] duration-150 focus:border-[#147E89] focus:outline-none focus:ring-2 focus:ring-[#147E89]/20 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function Textarea({
  className,
  rows = 3,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      rows={rows}
      className={cn(
        "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-base text-[#0A1033] placeholder:text-slate-400 transition-[border-color,box-shadow,background-color] duration-150 focus:border-[#147E89] focus:outline-none focus:ring-2 focus:ring-[#147E89]/20 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500",
        className,
      )}
      {...props}
    />
  );
}

export function Label({
  htmlFor,
  required,
  className,
  children,
}: {
  htmlFor?: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className={cn(
        "mb-1.5 block text-sm font-semibold text-[#0A1033]",
        className,
      )}
    >
      {children}
      {required && <span className="ml-1 text-red-700">*</span>}
    </label>
  );
}

export function Card({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-slate-200/80 bg-white p-6 vianney-shadow-card",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: "bg-slate-100/90 text-slate-700 border-slate-200/90",
  teal: "bg-[#EBF7F8] text-[#0F6872] border-[#1EA7B4]/30",
  amber: "bg-amber-50 text-amber-900 border-amber-300/80",
  red: "bg-red-50 text-red-900 border-red-300/80",
  green: "bg-emerald-50 text-emerald-900 border-emerald-300/80",
};

export function Badge({
  tone = "neutral",
  className,
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-[0.01em]",
        BADGE_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function AlertBox({
  tone = "error",
  title,
  className,
  children,
}: {
  tone?: "error" | "info" | "success";
  title?: string;
  className?: string;
  children: ReactNode;
}) {
  const styles = {
    error: "border-red-200 bg-red-50/90 text-red-950",
    info: "border-amber-200 bg-amber-50/90 text-amber-950",
    success: "border-emerald-200 bg-emerald-50/90 text-emerald-950",
  }[tone];

  return (
    <div
      role="alert"
      className={cn("rounded-xl border px-4 py-3.5 text-sm leading-relaxed", styles, className)}
    >
      {title && <p className="mb-1 font-display text-base font-bold">{title}</p>}
      <div>{children}</div>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("rounded-lg bg-slate-200/75 vianney-shimmer", className)}
    />
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300/90 bg-white/70 px-6 py-12 text-center",
        className,
      )}
    >
      {icon && (
        <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-xl bg-[#EBF7F8] text-[#147E89]">
          {icon}
        </div>
      )}
      <h3 className="font-display text-lg font-bold text-[#0A1033]">{title}</h3>
      {description && (
        <p className="mt-1.5 max-w-md text-sm text-slate-600">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export type StatCardTone = BadgeTone | "navy";

const STAT_ICON_TONES: Record<StatCardTone, string> = {
  neutral: "bg-slate-100 text-slate-700",
  teal: "bg-[#EBF7F8] text-[#147E89]",
  amber: "bg-amber-50 text-amber-700",
  red: "bg-red-50 text-red-700",
  green: "bg-emerald-50 text-emerald-700",
  navy: "bg-[#0A1033]/8 text-[#0A1033]",
};

const STAT_ACTIVE_TONES: Record<StatCardTone, string> = {
  neutral: "border-slate-400 ring-2 ring-slate-300/70 bg-slate-50/70",
  teal: "border-[#147E89] ring-2 ring-[#1EA7B4]/25 bg-[#EBF7F8]/50",
  amber: "border-amber-400 ring-2 ring-amber-300/40 bg-amber-50/50",
  red: "border-red-400 ring-2 ring-red-300/40 bg-red-50/50",
  green: "border-emerald-400 ring-2 ring-emerald-300/40 bg-emerald-50/50",
  navy: "border-[#0A1033] ring-2 ring-[#0A1033]/20 bg-[#0A1033]/[0.03]",
};

export function StatCard({
  icon,
  label,
  value,
  helper,
  tone = "teal",
  onClick,
  active = false,
  className,
}: {
  icon?: ReactNode;
  label: string;
  value: string | number;
  helper?: string;
  tone?: StatCardTone;
  onClick?: () => void;
  active?: boolean;
  className?: string;
}) {
  const baseClassName = cn(
    "flex w-full items-start justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-4 text-left vianney-shadow-card",
    onClick &&
      "transition-[transform,border-color,box-shadow,background-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-slate-300 hover:shadow-[var(--shadow-card-hover)] active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147E89] focus-visible:ring-offset-2",
    active && STAT_ACTIVE_TONES[tone],
    className,
  );

  const content = (
    <>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          {label}
        </p>
        <p className="mt-1.5 font-display text-2xl font-bold leading-none text-[#0A1033] tabular-nums">
          {value}
        </p>
        {helper && (
          <p className="mt-1.5 text-xs text-slate-500">{helper}</p>
        )}
      </div>
      {icon && (
        <div
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
            STAT_ICON_TONES[tone],
          )}
        >
          {icon}
        </div>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        className={baseClassName}
      >
        {content}
      </button>
    );
  }

  return <div className={baseClassName}>{content}</div>;
}
