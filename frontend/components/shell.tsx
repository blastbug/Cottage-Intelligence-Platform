"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import {
  Bot,
  ChartNoAxesColumnIncreasing,
  ChevronRight,
  Database,
  FileText,
  House,
  Layers,
  Link2,
  MapPin,
  Search,
  Settings,
  Sparkles,
  Trees,
  Users,
} from "lucide-react";
import sidebarImg from "@/assets/sidebar-forest.png";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { useIdleLock } from "@/lib/idle";
import { Logo } from "./scene";
import { cn, Status } from "./ui";

type NavItem = { href: string; label: string; icon: React.ElementType; match?: string[] };

const MAIN: NavItem[] = [
  { href: "/", label: "Dashboard", icon: House },
  { href: "/performance", label: "SEO & AEO Performance", icon: ChartNoAxesColumnIncreasing, match: ["/aeo"] },
  { href: "/keywords", label: "Keyword Intelligence", icon: Search },
  { href: "/competitors", label: "Competitor Analysis", icon: Users },
  { href: "/gaps", label: "Content Gap Analysis", icon: Layers },
  { href: "/regions", label: "Regional Opportunities", icon: MapPin },
  { href: "/recommendations", label: "Page Recommendations", icon: Sparkles },
  { href: "/runs", label: "Reports", icon: FileText },
];

const DATA: NavItem[] = [
  { href: "/analyze", label: "Data Pipeline", icon: Database },
  { href: "/agents", label: "AI Agents", icon: Bot },
  { href: "/integrations", label: "Integrations", icon: Link2 },
  { href: "/settings", label: "Settings", icon: Settings },
];

function isActive(pathname: string, item: NavItem) {
  if (item.href === "/") return pathname === "/";
  return pathname.startsWith(item.href) || (item.match ?? []).some((m) => pathname.startsWith(m));
}

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  // The sign-in screen stands alone: no navigation, and no data requests before the visitor is signed in.
  if (pathname === "/login") return <>{children}</>;
  return <AppShell>{children}</AppShell>;
}

function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const health = useApi(() => api.health(), [], 10000);
  const h = health.data;
  const online = !!h && !health.error;
  const running = !!h?.active_run_id;
  useIdleLock();

  // Tell the visitor log (app/auth/seen) which screen is on show, once per screen change.
  useEffect(() => {
    fetch("/auth/seen", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: pathname }),
      keepalive: true,
    }).catch(() => {});
  }, [pathname]);

  const dot = (item: NavItem) => {
    if (item.href === "/analyze") {
      return (
        <span
          className={cn("ml-auto size-2.5 rounded-full", online ? "dot-glow bg-[#3ee08a]" : "bg-[#f25555]", running && "dot-live")}
          title={!online ? "API offline" : running ? `Analysis #${h?.active_run_id} running` : "Pipeline online"}
          aria-label={!online ? "API offline" : running ? "Analysis running" : "Pipeline online"}
        />
      );
    }
    if (item.href === "/integrations" && h && !h.ai_enabled) {
      return <span className="ml-auto size-2.5 rounded-full bg-[#f5b014] shadow-[0_0_8px_rgba(245,176,20,0.8)]" title="AI not configured" aria-label="AI not configured" />;
    }
    return null;
  };

  const link = (item: NavItem, compact = false) => {
    const active = isActive(pathname, item);
    const Icon = item.icon;
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex items-center rounded-[10px] transition-colors",
          compact ? "gap-2 px-3 py-2 text-xs whitespace-nowrap" : "gap-[14px] px-[14px] py-[9px] text-[15px] whitespace-nowrap",
          active ? "nav-active font-semibold text-white" : "font-normal text-[#e8eef4] hover:bg-white/[0.06] hover:text-white",
        )}
      >
        {!compact && <Icon className="size-[22px] shrink-0" strokeWidth={1.6} aria-hidden />}
        {item.label}
        {!compact && dot(item)}
      </Link>
    );
  };

  return (
    <div className="flex min-h-[calc(100vh/var(--app-zoom))]">
      <aside className="sidebar sticky top-0 hidden h-[calc(100vh/var(--app-zoom))] w-[270px] shrink-0 overflow-hidden lg:block">
        {/* supplied forest image under a navy wash (mockup: #071623 top, muted mountains at the foot) */}
        <div className="absolute inset-0" aria-hidden>
          <Image src={sidebarImg} alt="" fill sizes="270px" placeholder="blur" className="object-cover object-bottom" />
        </div>
        <div className="absolute inset-0" style={{ background: "rgba(9, 24, 33, 0.7)" }} aria-hidden />
        <div className="absolute inset-x-0 top-0 h-1/2" style={{ background: "linear-gradient(180deg, rgba(7,22,35,0.55), rgba(7,22,35,0))" }} aria-hidden />

        <div className="relative flex h-full flex-col">
          <Link href="/" className="flex items-center gap-3 px-[22px] pt-[40px] pb-[34px]">
            <Logo className="size-[52px] shrink-0" />
            <div className="leading-tight">
              <div className="text-[19px] font-bold tracking-[-0.01em] text-white">My Own Cottage</div>
              <div className="mt-1 text-[11.5px] font-medium whitespace-nowrap text-[#dbe4ec]">AI Growth Intelligence Platform</div>
            </div>
          </Link>

          <nav className="flex flex-col gap-[3px] px-[16px]" aria-label="Main">
            {MAIN.map((i) => link(i))}
          </nav>

          <div className="mx-[22px] mt-4 mb-5 border-t border-white/[0.12]" />
          <div className="px-[30px] pb-2.5 text-[12.5px] font-semibold tracking-[0.12em] text-[#c9d4de] uppercase">Data &amp; Automation</div>
          <nav className="flex flex-col gap-[3px] px-[16px]" aria-label="Data and automation">
            {DATA.map((i) => link(i))}
          </nav>

          <div className="mt-auto px-[22px] pb-[30px]">
            <Link
              href="/regions"
              className="flex items-center gap-3 rounded-xl border border-[rgba(80,220,140,0.5)] bg-[linear-gradient(135deg,rgba(18,72,56,0.82),rgba(8,36,44,0.88))] py-3 pr-2.5 pl-3 shadow-[0_0_20px_-6px_rgba(46,224,124,0.45),inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur hover:border-[rgba(96,240,156,0.75)]"
            >
              <span className="flex size-[44px] shrink-0 items-center justify-center rounded-lg bg-[linear-gradient(145deg,#1d8a4c,#0e5a33)] shadow-[inset_0_1px_0_rgba(255,255,255,0.15)]" aria-hidden>
                <Trees className="size-7 text-[#9df5c2]" strokeWidth={1.8} />
              </span>
              <div className="min-w-0 flex-1 leading-tight">
                <div className="text-[15px] font-bold whitespace-nowrap text-white">Ontario Market</div>
                <div className="mt-1 text-[13px] whitespace-nowrap text-[#dbe4ec]">
                  {online ? <span className="font-semibold text-[#3ee08a]">Active</span> : <span className="font-semibold text-[#ff9b9b]">Offline</span>} · 8 regions
                </div>
              </div>
              <ChevronRight className="size-5 shrink-0 text-white" aria-hidden />
            </Link>
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        {/* compact navigation below the lg breakpoint */}
        <header className="sidebar flex items-center gap-2.5 px-4 py-3 lg:hidden">
          <Logo className="size-8" />
          <span className="text-sm font-bold">My Own Cottage</span>
        </header>
        <nav className="flex gap-1 overflow-x-auto border-b border-border bg-[#061829] px-3 py-2 lg:hidden" aria-label="Sections">
          {[...MAIN, ...DATA].map((i) => link(i, true))}
        </nav>

        {running && !pathname.startsWith(`/runs/${h?.active_run_id}`) && (
          <Link
            href={`/runs/${h?.active_run_id}`}
            className="relative z-30 flex items-center gap-2 border-b border-[rgba(62,224,138,0.25)] bg-[rgba(18,72,56,0.85)] px-6 py-2 text-xs font-semibold text-good-ink"
          >
            <Status kind="running" label={`Analysis #${h?.active_run_id} is running. View live progress →`} />
          </Link>
        )}
        {!!health.error && (
          <div className="relative z-30 border-b border-[rgba(242,85,85,0.3)] bg-[rgba(90,20,24,0.85)] px-6 py-2">
            <Status kind="critical" label="Cannot reach the API (backend on port 8000). Start it with start-backend.ps1." />
          </div>
        )}
        <main className="px-5 py-6">{children}</main>
      </div>
    </div>
  );
}
