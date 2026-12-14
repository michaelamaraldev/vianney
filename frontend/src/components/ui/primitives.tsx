import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { X } from "lucide-react";
import {
  AnimatePresence,
  motion,
  useDragControls,
  useMotionValue,
  useReducedMotion,
  useSpring,
  type HTMLMotionProps,
  type PanInfo,
} from "motion/react";
import { cn } from "../../lib/utils";
import type { BadgeTone } from "../../types/api";

const NUMERIC_STRING_RE = /^-?\d+(?:\.\d+)?$/;

export interface AnimatedNumberProps {
  value: number | string;
  className?: string;
}

function parseNumericValue(value: number | string): {
  numeric: number;
  decimals: number;
} | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    const str = String(value);
    const dot = str.indexOf(".");
    return { numeric: value, decimals: dot === -1 ? 0 : str.length - dot - 1 };
  }
  const trimmed = value.trim();
  if (!NUMERIC_STRING_RE.test(trimmed)) return null;
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric)) return null;
  const dot = trimmed.indexOf(".");
  return { numeric, decimals: dot === -1 ? 0 : trimmed.length - dot - 1 };
}

function formatNumeric(val: number, decimals: number): string {
  if (decimals <= 0) return String(Math.round(val));
  return val.toFixed(decimals);
}

function SpringAnimatedNumber({
  target,
  decimals,
  className,
}: {
  target: number;
  decimals: number;
  className?: string;
}) {
  const shouldReduceMotion = useReducedMotion();
  const motionValue = useMotionValue(target);
  const springValue = useSpring(motionValue, {
    stiffness: 180,
    damping: 28,
    mass: 0.8,
  });
  const spanRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (shouldReduceMotion) {
      motionValue.jump(target);
      if (spanRef.current) {
        spanRef.current.textContent = formatNumeric(target, decimals);
      }
      return;
    }
    motionValue.set(target);
  }, [target, decimals, shouldReduceMotion, motionValue]);

  useEffect(() => {
    if (shouldReduceMotion) return;
    const unsubscribe = springValue.on("change", (latest) => {
      if (spanRef.current) {
        spanRef.current.textContent = formatNumeric(latest, decimals);
      }
    });
    return unsubscribe;
  }, [springValue, decimals, shouldReduceMotion]);

  return (
    <span ref={spanRef} className={cn("tabular-nums", className)}>
      {formatNumeric(target, decimals)}
    </span>
  );
}

export function AnimatedNumber({ value, className }: AnimatedNumberProps) {
  const shouldReduceMotion = useReducedMotion();
  const parsed = parseNumericValue(value);

  if (parsed !== null) {
    return (
      <SpringAnimatedNumber
        target={parsed.numeric}
        decimals={parsed.decimals}
        className={className}
      />
    );
  }

  return (
    <span className={cn("relative inline-block tabular-nums", className)}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={String(value)}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{
            duration: shouldReduceMotion ? 0 : 0.15,
            ease: [0.23, 1, 0.32, 1],
          }}
          className="inline-block"
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

export interface MorphingContentProps {
  contentKey: string;
  children: ReactNode;
  className?: string;
}

export function MorphingContent({
  contentKey,
  children,
  className,
}: MorphingContentProps) {
  const shouldReduceMotion = useReducedMotion();

  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span
        key={contentKey}
        initial={
          shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.96 }
        }
        animate={
          shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }
        }
        exit={
          shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.96 }
        }
        transition={{
          duration: shouldReduceMotion ? 0 : 0.14,
          ease: [0.23, 1, 0.32, 1],
        }}
        className={cn("inline-flex items-center justify-center gap-2", className)}
      >
        {children}
      </motion.span>
    </AnimatePresence>
  );
}

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "outline"
  | "ghost"
  | "danger";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  isLoading?: boolean;
  loadingText?: string;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-[#147E89] text-white hover:bg-[#0F6B75] focus-visible:ring-[#147E89] shadow-[0_1px_2px_rgba(15,23,42,0.12)]",
  secondary:
    "bg-[#0A1033] text-white hover:bg-[#141D4D] focus-visible:ring-[#0A1033] shadow-[0_1px_2px_rgba(15,23,42,0.14)]",
  outline:
    "border border-slate-200 bg-white text-[#0A1033] hover:bg-slate-50 hover:border-slate-300 focus-visible:ring-[#147E89] shadow-[0_1px_2px_rgba(15,23,42,0.04)]",
  ghost:
    "bg-transparent text-slate-600 hover:bg-slate-100/80 hover:text-[#0A1033] focus-visible:ring-[#147E89]",
  danger:
    "bg-[#DC2626] text-white hover:bg-[#B91C1C] focus-visible:ring-[#DC2626] shadow-[0_1px_2px_rgba(127,29,29,0.14)]",
};

const BUTTON_TAP_SPRING = {
  type: "spring" as const,
  stiffness: 520,
  damping: 32,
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
  const isDisabled = Boolean(disabled || isLoading);

  return (
    <motion.button
      disabled={isDisabled}
      whileTap={isDisabled ? undefined : { scale: 0.97 }}
      transition={BUTTON_TAP_SPRING}
      className={cn(
        "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 py-2 text-[15px] font-medium transition-[background-color,border-color,color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-55",
        BUTTON_VARIANTS[variant],
        className,
      )}
      {...(props as HTMLMotionProps<"button">)}
    >
      <MorphingContent contentKey={isLoading ? "loading" : "idle"}>
        {isLoading ? loadingText : children}
      </MorphingContent>
    </motion.button>
  );
}

const FIELD_BASE =
  "min-h-10 w-full rounded-lg border border-slate-200/85 bg-white px-3.5 py-2 text-[15px] text-[#0A1033] placeholder:text-slate-400 transition-[border-color,box-shadow,background-color] duration-150 focus:border-[#147E89] focus:outline-none focus:ring-4 focus:ring-[#1EA7B4]/12 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500";

export function Input({
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(FIELD_BASE, className)} {...props} />;
}

export function Select({
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(FIELD_BASE, className)} {...props}>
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
      className={cn(FIELD_BASE, "py-2.5", className)}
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
        "mb-1.5 block text-sm font-medium text-slate-700",
        className,
      )}
    >
      {children}
      {required && <span className="ml-1 text-[#DC2626]">*</span>}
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
        "rounded-xl border border-slate-200/85 bg-white p-6 vianney-shadow-card",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: "bg-slate-100 text-slate-700 ring-slate-900/5",
  teal: "bg-[#EBF7F8] text-[#0F6B75] ring-[#147E89]/15",
  amber: "bg-amber-50 text-amber-800 ring-amber-600/15",
  red: "bg-red-50 text-red-700 ring-red-600/15",
  green: "bg-emerald-50 text-emerald-800 ring-emerald-600/15",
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
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset",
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
    error: "border-red-200/90 bg-red-50/75 text-red-950",
    info: "border-amber-200/90 bg-amber-50/75 text-amber-950",
    success: "border-emerald-200/90 bg-emerald-50/75 text-emerald-950",
  }[tone];

  return (
    <div
      role="alert"
      className={cn(
        "rounded-xl border px-4 py-3 text-sm leading-relaxed",
        styles,
        className,
      )}
    >
      {title && (
        <p className="mb-1 font-display text-[15px] font-semibold">{title}</p>
      )}
      <div>{children}</div>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("rounded-lg bg-slate-200/70 vianney-shimmer", className)}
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
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200/90 bg-white px-6 py-12 text-center",
        className,
      )}
    >
      {icon && (
        <div className="mb-3.5 flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200/80 bg-[#FAFAFA] text-slate-500">
          {icon}
        </div>
      )}
      <h3 className="font-display text-base font-semibold text-[#0A1033]">
        {title}
      </h3>
      {description && (
        <p className="mt-1 max-w-md text-sm text-slate-500">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export type StatCardTone = BadgeTone | "navy";

const STAT_DOT_TONES: Record<StatCardTone, string> = {
  neutral: "bg-slate-400",
  teal: "bg-[#147E89]",
  amber: "bg-amber-500",
  red: "bg-red-500",
  green: "bg-emerald-500",
  navy: "bg-[#0A1033]",
};

const STAT_ICON_TEXT_TONES: Record<StatCardTone, string> = {
  neutral: "text-slate-400",
  teal: "text-[#147E89]",
  amber: "text-amber-600",
  red: "text-red-600",
  green: "text-emerald-600",
  navy: "text-[#0A1033]",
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
  const shouldReduceMotion = useReducedMotion();

  const baseClassName = cn(
    "flex w-full items-start justify-between gap-3 rounded-xl border border-slate-200/85 bg-white p-4 text-left vianney-shadow-card",
    onClick &&
      "transition-[border-color,box-shadow] duration-150 hover:border-slate-300 hover:shadow-[var(--shadow-card-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147E89] focus-visible:ring-offset-2",
    active && "border-[#147E89] ring-2 ring-[#1EA7B4]/20",
    className,
  );

  const content = (
    <>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={cn(
              "h-1.5 w-1.5 shrink-0 rounded-full",
              STAT_DOT_TONES[tone],
            )}
          />
          <p className="truncate text-sm text-slate-500">{label}</p>
        </div>
        <p className="mt-2 font-display text-2xl font-semibold leading-none text-[#0A1033] tabular-nums">
          <AnimatedNumber value={value} />
        </p>
        {helper && (
          <p className="mt-1.5 text-xs text-slate-500">{helper}</p>
        )}
      </div>
      {icon && (
        <div
          aria-hidden="true"
          className={cn(
            "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-50/90",
            STAT_ICON_TEXT_TONES[tone],
          )}
        >
          {icon}
        </div>
      )}
    </>
  );

  if (onClick) {
    return (
      <motion.button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        whileHover={shouldReduceMotion ? undefined : { y: -2 }}
        whileTap={{ scale: 0.985 }}
        transition={BUTTON_TAP_SPRING}
        className={baseClassName}
      >
        {content}
      </motion.button>
    );
  }

  return <div className={baseClassName}>{content}</div>;
}

function useBodyScrollLock(locked: boolean) {
  useEffect(() => {
    if (!locked) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [locked]);
}

function useEscapeKey(active: boolean, onEscape: () => void) {
  useEffect(() => {
    if (!active) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onEscape();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [active, onEscape]);
}

export interface SlideOverDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  headerExtra?: ReactNode;
  children: ReactNode;
  maxWidthClass?: string;
}

export function SlideOverDrawer({
  open,
  onClose,
  title,
  subtitle,
  headerExtra,
  children,
  maxWidthClass = "max-w-xl",
}: SlideOverDrawerProps) {
  const titleId = useId();
  const shouldReduceMotion = useReducedMotion();
  const dragControls = useDragControls();

  useBodyScrollLock(open);
  useEscapeKey(open, onClose);

  const handleDragEnd = (
    _event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo,
  ) => {
    if (info.offset.x > 110 || info.velocity.x > 450) {
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
            onClick={onClose}
            className="fixed inset-0 bg-[#0A1033]/25 backdrop-blur-[1px]"
          />

          <motion.aside
            initial={
              shouldReduceMotion ? { opacity: 0 } : { x: "100%" }
            }
            animate={shouldReduceMotion ? { opacity: 1 } : { x: 0 }}
            exit={
              shouldReduceMotion ? { opacity: 0 } : { x: "100%" }
            }
            transition={
              shouldReduceMotion
                ? { duration: 0.15 }
                : { type: "spring", stiffness: 420, damping: 38 }
            }
            drag={shouldReduceMotion ? false : "x"}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ left: 0 }}
            dragElastic={{ left: 0.04, right: 0.22 }}
            dragSnapToOrigin
            onDragEnd={handleDragEnd}
            className={cn(
              "relative z-10 flex h-full w-full flex-col border-l border-slate-200/85 bg-white vianney-shadow-drawer",
              maxWidthClass,
            )}
          >
            {!shouldReduceMotion && (
              <div
                aria-hidden="true"
                onPointerDown={(event) => dragControls.start(event)}
                className="group/handle absolute inset-y-0 left-0 z-20 flex w-4 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
              >
                <span className="h-10 w-1 rounded-full bg-slate-300/75 transition-colors duration-150 group-hover/handle:bg-slate-400/90" />
              </div>
            )}

            <header
              onPointerDown={(event) => {
                if (shouldReduceMotion) return;
                const target = event.target as HTMLElement | null;
                if (target?.closest("button, a, input, select, textarea")) {
                  return;
                }
                dragControls.start(event);
              }}
              className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200/85 px-6 py-4"
            >
              <div className="min-w-0 flex-1">
                <h2
                  id={titleId}
                  className="font-display text-lg font-semibold text-[#0A1033]"
                >
                  {title}
                </h2>
                {subtitle && (
                  <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {headerExtra}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Fechar painel"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-[background-color,color] duration-150 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147E89]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </header>

            <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}

export interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  maxWidthClass?: string;
  disableClose?: boolean;
}

export function ModalDialog({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidthClass = "max-w-lg",
  disableClose = false,
}: ModalDialogProps) {
  const titleId = useId();
  const shouldReduceMotion = useReducedMotion();

  useBodyScrollLock(open);
  useEscapeKey(open && !disableClose, onClose);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
            onClick={disableClose ? undefined : onClose}
            className="fixed inset-0 bg-[#0A1033]/30 backdrop-blur-[1px]"
          />

          <motion.div
            initial={
              shouldReduceMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.96, y: 8 }
            }
            animate={
              shouldReduceMotion
                ? { opacity: 1 }
                : { opacity: 1, scale: 1, y: 0 }
            }
            exit={
              shouldReduceMotion
                ? { opacity: 0 }
                : {
                    opacity: 0,
                    scale: 0.97,
                    y: 4,
                    transition: { duration: 0.15, ease: [0.23, 1, 0.32, 1] },
                  }
            }
            transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
            className={cn(
              "relative z-10 flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl border border-slate-200/85 bg-white vianney-shadow-modal",
              maxWidthClass,
            )}
          >
            <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200/85 px-6 py-4">
              <div className="min-w-0 flex-1">
                <h2
                  id={titleId}
                  className="font-display text-lg font-semibold text-[#0A1033]"
                >
                  {title}
                </h2>
                {subtitle && (
                  <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>
                )}
              </div>
              {!disableClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Fechar janela"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-[background-color,color] duration-150 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147E89]"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </header>

            <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export interface PageTransitionProps {
  children: ReactNode;
  className?: string;
}

export function PageTransition({ children, className }: PageTransitionProps) {
  const shouldReduceMotion = useReducedMotion();

  return (
    <motion.div
      initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
      animate={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
