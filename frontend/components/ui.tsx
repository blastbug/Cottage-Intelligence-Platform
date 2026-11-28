"use client";

import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import Link from "next/link";
import { AlertTriangle, ArrowRight, CheckCircle2, Info, Loader2, XCircle } from "lucide-react";
import * as React from "react";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// ------------------------------------------------------------------ Card

export function Card({
  className,
  variant = "default",
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { variant?: "default" | "highlight" }) {
  return <div className={cn("panel", variant === "highlight" && "panel-highlight", className)} {...props} />;
}

export type IconTone = "green" | "blue" | "purple" | "violet" | "amber" | "teal" | "rose";

// "soft": dark tinted square with a coloured glyph (card headers). "solid": filled tile (KPI cards).
const SOFT: Record<IconTone, { bg: string; fg: string; ring: string }> = {
  green: { bg: "linear-gradient(145deg, rgba(34,170,110,0.38), rgba(16,96,72,0.42))", fg: "#62f0a2", ring: "rgba(70,220,140,0.28)" },
  blue: { bg: "linear-gradient(145deg, rgba(56,130,220,0.38), rgba(24,70,140,0.42))", fg: "#9ccaff", ring: "rgba(100,160,240,0.3)" },
  purple: { bg: "linear-gradient(145deg, rgba(110,100,230,0.4), rgba(60,52,150,0.42))", fg: "#c3bbff", ring: "rgba(140,130,240,0.32)" },
  violet: { bg: "linear-gradient(145deg, rgba(160,96,230,0.4), rgba(96,48,160,0.42))", fg: "#e2c2ff", ring: "rgba(180,130,240,0.32)" },
  amber: { bg: "linear-gradient(145deg, rgba(190,150,50,0.42), rgba(110,86,30,0.45))", fg: "#ffd447", ring: "rgba(230,190,80,0.3)" },
  teal: { bg: "linear-gradient(145deg, rgba(30,170,150,0.38), rgba(14,96,92,0.42))", fg: "#8af0d8", ring: "rgba(70,220,190,0.28)" },
  rose: { bg: "linear-gradient(145deg, rgba(230,90,130,0.38), rgba(140,40,80,0.42))", fg: "#ffb3cb", ring: "rgba(240,120,160,0.3)" },
};
const SOLID: Record<IconTone, { bg: string; fg: string }> = {
  green: { bg: "linear-gradient(150deg, #1e9152 0%, #0f5d36 100%)", fg: "#b8f7d2" },
  purple: { bg: "linear-gradient(150deg, #4c51b8 0%, #2e3384 100%)", fg: "#e0dcff" },
  blue: { bg: "linear-gradient(150deg, #2a78d6 0%, #164e9c 100%)", fg: "#dff0ff" },
  violet: { bg: "linear-gradient(150deg, #8d68d4 0%, #5d3c9e 100%)", fg: "#fbe2ff" },
  amber: { bg: "linear-gradient(150deg, #b98a1c 0%, #7a5a10 100%)", fg: "#fff0c2" },
  teal: { bg: "linear-gradient(150deg, #1c9a88 0%, #0f6258 100%)", fg: "#cbfff2" },
  rose: { bg: "linear-gradient(150deg, #c9507a 0%, #86304f 100%)", fg: "#ffe0ea" },
};

export function IconTile({
  icon: Icon,
  tone = "green",
  size = "md",
  variant = "soft",
  className,
}: {
  icon: React.ElementType;
  tone?: IconTone;
  size?: "sm" | "md" | "lg";
  variant?: "soft" | "solid";
  className?: string;
}) {
  const box = size === "lg" ? "size-[50px] rounded-xl" : size === "sm" ? "size-8 rounded-lg" : "size-10 rounded-[10px]";
  const ic = size === "lg" ? "size-[26px]" : size === "sm" ? "size-4" : "size-[22px]";
  const style =
    variant === "solid"
      ? { background: SOLID[tone].bg, boxShadow: "inset 0 1px 0 rgba(255,255,255,0.2), 0 6px 16px -8px rgba(0,0,0,0.8)" }
      : { background: SOFT[tone].bg, boxShadow: `inset 0 0 0 1px ${SOFT[tone].ring}` };
  const fg = variant === "solid" ? SOLID[tone].fg : SOFT[tone].fg;
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center", box, className)} style={style} aria-hidden>
      <Icon className={ic} style={{ color: fg }} strokeWidth={2} />
    </span>
  );
}

export function CardHeader({
  title,
  description,
  action,
  icon,
  tone = "green",
  info,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  icon?: React.ElementType;
  tone?: IconTone;
  info?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-4 px-[18px] pt-[16px] pb-3", className)}>
      <div className="flex min-w-0 items-center gap-3">
        {icon && <IconTile icon={icon} tone={tone} />}
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-[18.5px] font-bold tracking-[-0.01em] text-white">
            {title}
            {info && (
              <span title={info} className="inline-flex cursor-help text-ink-3 hover:text-ink-2">
                <Info className="size-4" aria-label={info} />
              </span>
            )}
          </h3>
          {description && <p className="mt-0.5 text-xs text-ink-2">{description}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

export function CardBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("px-5 pb-5", className)} {...props} />;
}

export function ViewAll({ href, label = "View All", tone = "green" }: { href: string; label?: string; tone?: "green" | "blue" }) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 pt-2 text-[14.5px] font-semibold",
        tone === "blue" ? "text-[#6aaaf0] hover:text-[#9cc8ff]" : "text-[#3ee08a] hover:text-[#7cf5ae]",
      )}
    >
      {label} <ArrowRight className="size-4" aria-hidden />
    </Link>
  );
}

// ------------------------------------------------------------------ Button

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export const Button = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; loading?: boolean; size?: "sm" | "md" }
>(function Button({ className, variant = "primary", size = "md", loading, children, disabled, ...props }, ref) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-8 px-3 text-xs" : "h-10 px-4 text-sm",
        variant === "primary" && "btn-primary text-white",
        variant === "secondary" && "border border-border-strong bg-white/[0.04] text-ink hover:bg-white/[0.08]",
        variant === "ghost" && "text-ink-2 hover:bg-white/[0.06] hover:text-ink",
        variant === "danger" && "text-critical-ink hover:bg-white/[0.06]",
        className,
      )}
      {...props}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
});

// ------------------------------------------------------------------ Inputs

const field =
  "w-full rounded-xl border border-border-strong bg-white/[0.03] text-sm text-ink placeholder:text-ink-3 transition-colors focus:border-brand focus:bg-white/[0.05] focus:outline-none";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...props }, ref) {
    return <input ref={ref} className={cn(field, "h-10 px-3", className)} {...props} />;
  },
);

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...props }, ref) {
    return <textarea ref={ref} className={cn(field, "px-3 py-2", className)} {...props} />;
  },
);

export function Select({ className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(field, "h-10 w-auto px-3", className)} {...props} />;
}

export function Label({ children, hint, htmlFor }: { children: React.ReactNode; hint?: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block">
      <span className="text-sm font-semibold text-ink">{children}</span>
      {hint && <span className="mt-0.5 block text-xs text-ink-2">{hint}</span>}
    </label>
  );
}

// ------------------------------------------------------------------ Badge & pills

type Tone = "neutral" | "brand" | "good" | "warning" | "critical" | "info";

const BADGE: Record<Tone, string> = {
  neutral: "border-white/10 bg-white/[0.06] text-ink-2",
  brand: "border-[rgba(70,220,140,0.3)] bg-[rgba(30,150,90,0.25)] text-good-ink",
  good: "border-[rgba(70,220,140,0.3)] bg-[rgba(30,150,90,0.25)] text-good-ink",
  warning: "border-[rgba(240,200,90,0.3)] bg-[rgba(150,115,20,0.35)] text-warning-ink",
  critical: "border-[rgba(255,120,120,0.3)] bg-[rgba(150,40,46,0.35)] text-critical-ink",
  info: "border-[rgba(110,170,240,0.3)] bg-[rgba(40,90,160,0.35)] text-[#b5d6ff]",
};

// Filled pills as in the mockup (High / Low = green, Medium = amber).
const PILL: Record<Tone, string> = {
  neutral: "border-white/10 bg-[#2a3d55] text-[#d5dee8]",
  brand: "border-[rgba(110,240,170,0.22)] bg-[#0b5f33] text-[#c4f7da]",
  good: "border-[rgba(110,240,170,0.22)] bg-[#0b5f33] text-[#c4f7da]",
  warning: "border-[rgba(255,220,120,0.22)] bg-[#614a10] text-[#ffe08a]",
  critical: "border-[rgba(255,140,140,0.22)] bg-[#6a1f26] text-[#ffc2c2]",
  info: "border-[rgba(130,180,240,0.22)] bg-[#1d4677] text-[#cfe4ff]",
};

export function Badge({ tone = "neutral", className, children }: { tone?: Tone; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] font-semibold", BADGE[tone], className)}>
      {children}
    </span>
  );
}

/** Rounded label pill (priority, competition level). Always carries a text label. */
export function Pill({ tone = "neutral", className, children }: { tone?: Tone; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex min-w-[60px] items-center justify-center whitespace-nowrap rounded-[9px] border px-3 py-[5px] text-[13.5px] font-semibold", PILL[tone], className)}>
      {children}
    </span>
  );
}

export function PriorityPill({ priority }: { priority: string }) {
  const tone = priority === "high" ? "good" : priority === "medium" ? "warning" : "neutral";
  return <Pill tone={tone} className="capitalize">{priority}</Pill>;
}

// ------------------------------------------------------------------ Status (icon + label, never colour alone)

export function Status({ kind, label, className }: { kind: "good" | "warning" | "critical" | "running" | "neutral"; label: string; className?: string }) {
  const Icon = { good: CheckCircle2, warning: AlertTriangle, critical: XCircle, running: Loader2, neutral: Info }[kind];
  const color = { good: "var(--good)", warning: "var(--warning)", critical: "var(--critical)", running: "var(--focus)", neutral: "var(--ink-3)" }[kind];
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-semibold text-ink", className)}>
      <Icon className={cn("size-3.5 shrink-0", kind === "running" && "animate-spin")} style={{ color }} aria-hidden />
      {label}
    </span>
  );
}

// ------------------------------------------------------------------ Tabs / segmented control

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: { id: T; label: string; count?: number; icon?: React.ElementType }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div role="tablist" className={cn("inline-flex max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-black/20 p-1", className)}>
      {tabs.map((t) => {
        const active = value === t.id;
        const Icon = t.icon;
        return (
          <button
            key={t.id}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.id)}
            className={cn(
              "flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors",
              active ? "nav-active text-white" : "text-ink-2 hover:bg-white/[0.05] hover:text-ink",
            )}
          >
            {Icon && <Icon className="size-4" aria-hidden />}
            {t.label}
            {t.count !== undefined && (
              <span className={cn("tnum rounded-md px-1.5 text-[11px]", active ? "bg-black/20 text-white" : "bg-white/[0.06] text-ink-2")}>{t.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ Progress / meter

export function Progress({ value, className }: { value: number; className?: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn("h-2 w-full overflow-hidden rounded-full bg-[#2a3e56]", className)}
    >
      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${pct}%`, background: "linear-gradient(90deg, #2bd673, #3cf888)", boxShadow: "0 0 10px rgba(60,248,136,0.45)" }} />
    </div>
  );
}

// ------------------------------------------------------------------ Stat tile

export function Stat({
  label,
  value,
  sub,
  icon,
  tone = "green",
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  icon?: React.ElementType;
  tone?: IconTone;
}) {
  return (
    <Card className="flex items-start gap-3.5 p-4">
      {icon && <IconTile icon={icon} tone={tone} />}
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-ink-2">{label}</div>
        <div className="tnum mt-0.5 text-2xl font-extrabold tracking-tight text-ink">{value}</div>
        {sub && <div className="mt-0.5 text-xs text-ink-2">{sub}</div>}
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ Misc

export function EmptyState({
  title,
  children,
  action,
  icon: Icon,
  className,
}: {
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  icon?: React.ElementType;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-strong bg-white/[0.015] px-6 py-12 text-center", className)}>
      {Icon && <IconTile icon={Icon} tone="teal" className="mb-3" />}
      <p className="text-sm font-semibold text-ink">{title}</p>
      {children && <div className="mt-1 max-w-md text-sm text-ink-2">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <div role="alert" className="flex items-start gap-2 rounded-xl border border-[rgba(239,83,80,0.3)] bg-[rgba(239,83,80,0.08)] px-3 py-2 text-sm text-ink">
      <XCircle className="mt-0.5 size-4 shrink-0" style={{ color: "var(--critical)" }} aria-hidden />
      <span>{msg}</span>
    </div>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-10 text-sm text-ink-2">
      <Loader2 className="size-4 animate-spin text-brand" aria-hidden /> {label}…
    </div>
  );
}

export function Table({ className, ...props }: React.TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div className="overflow-x-auto">
      <table className={cn("w-full border-collapse text-sm", className)} {...props} />
    </div>
  );
}

export function Th({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn("border-b border-border px-3 py-2.5 text-left text-xs font-semibold whitespace-nowrap text-ink-2 first:pl-5 last:pr-5", className)}
      {...props}
    />
  );
}

export function Td({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("border-b border-white/[0.05] px-3 py-2.5 align-top text-ink first:pl-5 last:pr-5", className)} {...props} />;
}
