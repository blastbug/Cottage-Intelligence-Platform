"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Bell, CalendarDays, ChevronDown } from "lucide-react";
import heroImg from "@/assets/hero-cottage.png";
import { api, fmtDate } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cn, Status } from "./ui";

// ------------------------------------------------------------------ hero photo with the mockup's treatment

const PHOTO_FILTER = "brightness(1) saturate(0.58) contrast(1.02)";
// Fade the photo out at its own bottom edge so it never ends in a hard line.
const PHOTO_MASK = { maskImage: "linear-gradient(180deg, #000 0%, #000 58%, transparent 96%)", WebkitMaskImage: "linear-gradient(180deg, #000 0%, #000 58%, transparent 96%)" };

/**
 * The cottage panorama framed as in the mockup. Its edges are continued with mirrored copies, so the
 * controls sit over forest and no image edge shows. Then: darkened, cooled, washed with navy on the left
 * (title side) and faded into the page.
 */
// Measured on the mockup: photo ≈ 0.85× the content width, cottage centred at ≈72%, roof just below the top.
const PHOTO_W = 85; // % of hero width
const PHOTO_LEFT = 5.7; // % — puts the cottage (78% across the panorama) at ≈72% of the hero
const PHOTO_SHIFT = "translateY(-20%)";

function HeroBackdrop() {
  const layer = "absolute top-0 aspect-[2172/724]";
  const img = (main = false) => (
    <Image
      src={heroImg}
      alt=""
      fill
      preload={main}
      placeholder={main ? "blur" : "empty"}
      sizes="(min-width: 1024px) 75vw, 90vw"
      className="object-cover"
      style={{ filter: PHOTO_FILTER }}
    />
  );
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {/* mirrored continuation on the left (sits under the navy wash) */}
      <div className={layer} style={{ width: `${PHOTO_W}%`, left: `${PHOTO_LEFT - PHOTO_W}%`, transform: `${PHOTO_SHIFT} scaleX(-1)`, ...PHOTO_MASK }}>
        {img()}
      </div>
      <div className={layer} style={{ width: `${PHOTO_W}%`, left: `${PHOTO_LEFT}%`, transform: PHOTO_SHIFT, ...PHOTO_MASK }}>
        {img(true)}
      </div>
      {/* mirrored continuation of the forest on the right, behind the controls */}
      <div className={layer} style={{ width: `${PHOTO_W}%`, left: `${PHOTO_LEFT + PHOTO_W}%`, transform: `${PHOTO_SHIFT} scaleX(-1)`, ...PHOTO_MASK }}>
        {img()}
      </div>
      {/* cool blue cast */}
      <div className="absolute inset-0 mix-blend-multiply" style={{ background: "rgba(40, 90, 170, 0.36)" }} />
      {/* navy wash, strongest behind the title */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(90deg, rgba(3,19,34,0.9) 0%, rgba(3,19,34,0.8) 15%, rgba(3,19,34,0.55) 28%, rgba(3,19,34,0.2) 38%, rgba(3,19,34,0.05) 50%, rgba(3,19,34,0.04) 80%, rgba(3,19,34,0.1) 100%)",
        }}
      />
      {/* top vignette for the controls, bottom fade into the page */}
      <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(1,18,32,0.12) 0%, rgba(1,18,32,0) 22%, rgba(1,18,32,0) 46%, rgba(1,18,32,0.6) 78%, #011220 100%)" }} />
    </div>
  );
}

// ------------------------------------------------------------------ notifications + avatar

export function HeaderActions({ children }: { children?: React.ReactNode }) {
  const runs = useApi(() => api.runs(), [], 15000);
  const project = useApi(() => api.project(), []);
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState<number>(0);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSeen(Number(window.localStorage.getItem("seenRunId") ?? 0));
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const list = runs.data?.slice(0, 6) ?? [];
  const newest = list[0]?.id ?? 0;
  const unread = newest > seen || list.some((r) => r.status === "running" || r.status === "queued");
  const name = project.data?.name ?? "My Own Cottage";
  const words = name.split(/\s+/).filter(Boolean);
  const initials = ((words[0]?.[0] ?? "") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();

  function toggle() {
    setOpen((o) => !o);
    if (newest) {
      window.localStorage.setItem("seenRunId", String(newest));
      setSeen(newest);
    }
  }

  return (
    <div className="relative z-20 flex items-center gap-4" ref={ref}>
      {children}
      <button
        onClick={toggle}
        aria-label="Notifications"
        aria-expanded={open}
        className="glass-control relative flex size-[46px] items-center justify-center rounded-xl text-white hover:bg-white/[0.08]"
      >
        <Bell className="size-[22px]" strokeWidth={1.9} aria-hidden />
        {unread && <span className="absolute top-2.5 right-2.5 size-2.5 rounded-full bg-[#ff4d4f] shadow-[0_0_6px_rgba(255,77,79,0.9)]" aria-label="New activity" />}
      </button>
      <span
        title={name}
        className="flex size-[46px] items-center justify-center rounded-full border-2 border-white/70 bg-[linear-gradient(160deg,#ffffff,#dfe6ec)] text-[15px] font-bold text-[#22303c] shadow-[0_4px_14px_rgba(0,0,0,0.45)]"
      >
        {initials}
      </span>
      {open && (
        <div
          role="dialog"
          aria-label="Analysis activity"
          className="absolute top-[58px] right-0 z-50 w-80 overflow-hidden rounded-[14px] border border-border-strong bg-[#0a1c2d]/[0.97] shadow-[0_24px_48px_-12px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.05)] backdrop-blur-md"
        >
          <div className="border-b border-border px-4 py-3 text-sm font-bold">Analysis activity</div>
          {list.length ? (
            <ul className="max-h-80 overflow-y-auto">
              {list.map((r) => (
                <li key={r.id}>
                  <Link href={`/runs/${r.id}`} onClick={() => setOpen(false)} className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-white/[0.04]">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">Analysis #{r.id} · {r.region_name}</div>
                      <div className="mt-0.5 text-xs text-ink-2">{fmtDate(r.finished_at ?? r.created_at)}</div>
                    </div>
                    {r.status === "completed" ? (
                      <Status kind="good" label={r.top_score ? `Top ${r.top_score.toFixed(0)}` : "Done"} />
                    ) : r.status === "failed" ? (
                      <Status kind="critical" label="Failed" />
                    ) : (
                      <Status kind="running" label={`${Math.round(r.progress * 100)}%`} />
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-6 text-sm text-ink-2">No analyses yet.</p>
          )}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ range picker

export const RANGES = [
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
  { days: 0, label: "All time" },
];

export function RangeSelect({ value, onChange }: { value: number; onChange: (d: number) => void }) {
  return (
    <label className="glass-control relative flex h-[46px] items-center rounded-xl hover:bg-white/[0.06]">
      <CalendarDays className="pointer-events-none absolute left-3.5 size-[19px] text-white" strokeWidth={1.9} aria-hidden />
      <span className="sr-only">Date range</span>
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-full cursor-pointer appearance-none bg-transparent pr-11 pl-11 text-[15px] font-semibold text-white focus:outline-none"
      >
        {RANGES.map((r) => (
          <option key={r.days} value={r.days}>
            {r.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3.5 size-[18px] text-white" aria-hidden />
    </label>
  );
}

// ------------------------------------------------------------------ page heroes

/**
 * Photo hero. On the dashboard, `children` (the KPI row) sits over the lower part of the photo,
 * exactly like the mockup; the photo fades into the page beneath it.
 */
export function Hero({
  eyebrow,
  title,
  description,
  controls,
  size = "lg",
  children,
}: {
  eyebrow: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  controls?: React.ReactNode;
  size?: "lg" | "md";
  children?: React.ReactNode;
}) {
  return (
    <section className={cn("relative -mx-5 -mt-6 mb-5", !children && (size === "lg" ? "h-[230px]" : "h-[182px]"))}>
      <HeroBackdrop />
      <div className={cn("relative flex items-start justify-between gap-6 px-5", size === "lg" ? "pt-8" : "pt-7")}>
        <div className="max-w-3xl min-w-0">
          <div className="text-[15px] font-bold tracking-[0.04em] text-white/90 uppercase">{eyebrow}</div>
          <h1
            className={cn(
              "mt-1 font-bold tracking-[-0.01em] text-white [text-shadow:0_2px_18px_rgba(0,0,0,0.45)]",
              size === "lg" ? "text-[42px] leading-[1.12]" : "text-[32px] leading-tight",
            )}
          >
            {title}
          </h1>
          {description && <div className={cn("mt-1.5 text-[#dbe4ec]", size === "lg" ? "text-[16.5px]" : "text-[15px]")}>{description}</div>}
        </div>
        <div className="hidden shrink-0 pt-6 md:block">{controls ?? <HeaderActions />}</div>
      </div>
      {children && <div className="relative px-5 pt-6 pb-1">{children}</div>}
    </section>
  );
}

/** Standard page header: compact photo hero + optional action under it. */
export function PageHeader({
  title,
  description,
  action,
  eyebrow = "Growth intelligence for prefab & cottage homes",
}: {
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  eyebrow?: string;
}) {
  return (
    <>
      <Hero size="md" eyebrow={eyebrow} title={title} description={description} />
      {action && <div className="-mt-2 mb-5 flex flex-wrap items-center justify-end gap-2">{action}</div>}
    </>
  );
}
