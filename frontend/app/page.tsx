"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChartColumnIncreasing,
  House,
  Layers,
  Minus,
  Search,
  Sparkles,
  Target,
  TrendingUp,
  Users,
} from "lucide-react";
import type { Health, Overview, RunMetrics } from "@/lib/api";
import { api, fmtDate, fmtDay } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { HeaderActions, Hero, RangeSelect } from "@/components/header";
import {
  Button,
  Card,
  CardHeader,
  cn,
  EmptyState,
  ErrorNote,
  IconTile,
  type IconTone,
  Pill,
  PriorityPill,
  Spinner,
  Status,
  ViewAll,
} from "@/components/ui";
import { PageArt } from "@/components/page-art";
import { GapBar, Legend, ScoreChip, Sparkline, TREND, type TrendPoint, VisibilitySnapshot, VisibilityTrendChart } from "@/components/charts";

export default function DashboardPage() {
  const [days, setDays] = useState(30);
  const { data, error, loading } = useApi(() => api.overview(days), [days]);
  const health = useApi(() => api.health(), []);

  const hero = (kpis?: React.ReactNode) => (
    <Hero
      eyebrow="Growth intelligence for prefab & cottage homes"
      title="SEO & AEO Intelligence Platform"
      description="Turn search data, competitor insights and market trends into clear growth opportunities."
      controls={
        <HeaderActions>
          <RangeSelect value={days} onChange={setDays} />
        </HeaderActions>
      }
    >
      {kpis}
    </Hero>
  );

  if (loading && !data) return (<>{hero()}<Spinner /></>);
  if (error) return (<>{hero()}<ErrorNote error={error} /></>);
  if (!data) return null;

  if (!data.latest_run || !data.latest) {
    return (
      <>
        {hero()}
        <EmptyState
          icon={Search}
          title="No analysis yet"
          action={
            <Link href="/analyze">
              <Button>
                Run the first analysis <ArrowRight className="size-4" />
              </Button>
            </Link>
          }
        >
          Enter a few competitor websites. The pipeline crawls them, collects live search results, finds the gaps, and tells you which pages to build next.
        </EmptyState>
      </>
    );
  }

  return (
    <>
      {hero(<KpiRow data={data} />)}
      <div className="grid gap-[18px] xl:grid-cols-[1.17fr_1fr]">
        <VisibilityCard data={data} health={health.data} />
        <RecommendationsCard data={data} />
      </div>
      <div className="mt-[18px] grid gap-[18px] lg:grid-cols-2 2xl:grid-cols-[1fr_1.05fr_1fr]">
        <ContentGapCard data={data} />
        <KeywordCard data={data} />
        <CompetitorCard data={data} />
      </div>
    </>
  );
}

// ------------------------------------------------------------------ KPI row

function KpiRow({ data }: { data: Overview }) {
  const latest = data.latest!;
  const trend = data.trend;
  const inWindow = trend.some((m) => m.run_id === latest.run_id);
  const vals = (get: (m: RunMetrics) => number | null | undefined) =>
    trend.map(get).filter((v): v is number => typeof v === "number");
  const delta = (get: (m: RunMetrics) => number | null | undefined) => {
    const v = vals(get);
    return inWindow && v.length >= 2 ? Math.round((v[v.length - 1] - v[0]) * 10) / 10 : null;
  };
  const period = data.range_days ? `vs. first run in last ${data.range_days} days` : "vs. first run";
  const aeoVisible = latest.aeo ? Math.round((latest.aeo.ours * latest.aeo.sample) / 100) : 0;

  return (
    <div className="grid gap-[18px] sm:grid-cols-2 2xl:grid-cols-4">
      <KpiCard
        highlight
        icon={TrendingUp}
        tone="green"
        label="Search Visibility"
        info="Share of tracked buyer searches where myowncottage.ca appears in the top 10 results (latest run)."
        value={latest.seo ? `${Math.round(latest.seo.ours)}%` : "—"}
        delta={latest.seo ? delta((m) => m.seo?.ours) : null}
        deltaUnit=" pp"
        good
        spark={vals((m) => m.seo?.ours)}
        sparkColor="#3cf888"
        sub={latest.seo ? `Top-10 share of ${latest.seo.sample} tracked searches` : <Link href="/integrations" className="font-semibold text-[#4ef08f] hover:underline">Connect a SERP source →</Link>}
        period={period}
      />
      <KpiCard
        icon={Target}
        tone="purple"
        label="High-Value Opportunities"
        info="Keyword opportunities scoring 70 or more out of 100 in the latest run."
        value={latest.high_value.toLocaleString()}
        delta={delta((m) => m.high_value)}
        spark={vals((m) => m.high_value)}
        sparkColor="#a07cff"
        sub={`Score 70+ of ${latest.keywords} scored keywords`}
        period={period}
      />
      <KpiCard
        icon={Search}
        tone="blue"
        label="Tracked Keywords"
        info="Buyer queries discovered and scored in the latest run."
        value={latest.keywords.toLocaleString()}
        delta={delta((m) => m.keywords)}
        spark={vals((m) => m.keywords)}
        sparkColor="#3a9bff"
        sub={`${latest.seo?.sample ?? 0} checked in live search results`}
        period={period}
      />
      <KpiCard
        icon={Sparkles}
        tone="violet"
        label="AEO Visibility"
        info="Share of buyer questions where an AI assistant's answer (with live web search) mentions or cites myowncottage.ca."
        value={latest.aeo ? `${Math.round(latest.aeo.ours)}%` : "—"}
        delta={latest.aeo ? delta((m) => m.aeo?.ours) : null}
        deltaUnit=" pp"
        good
        spark={vals((m) => m.aeo?.ours)}
        sparkColor="#d17cff"
        sub={latest.aeo ? `${aeoVisible} of ${latest.aeo.sample} AI answers mention you` : <Link href="/integrations" className="font-semibold text-[#4ef08f] hover:underline">Enable AI answer checks →</Link>}
        period={period}
      />
    </div>
  );
}

function KpiCard({
  icon,
  tone,
  label,
  info,
  value,
  delta,
  deltaUnit = "",
  good = false,
  spark,
  sparkColor,
  sub,
  period,
  highlight,
}: {
  icon: React.ElementType;
  tone: IconTone;
  label: string;
  info: string;
  value: string;
  delta: number | null;
  deltaUnit?: string;
  good?: boolean;
  spark: number[];
  sparkColor: string;
  sub: React.ReactNode;
  period: string;
  highlight?: boolean;
}) {
  const DeltaIcon = delta === null ? null : delta > 0 ? ArrowUp : delta < 0 ? ArrowDown : Minus;
  // Visibility metrics: up is good. Counts are neutral (more keywords is not better or worse by itself).
  const deltaStyle =
    delta === null || delta === 0 || !good
      ? "bg-[rgba(70,120,190,0.28)] text-[#b5d6ff]"
      : delta > 0
        ? "bg-[rgba(18,110,72,0.55)] text-[#4ef08f]"
        : "bg-[rgba(140,40,46,0.5)] text-[#ff9b9b]";
  return (
    <div className={cn("glass relative overflow-hidden px-[18px] pt-[18px] pb-4", highlight && "glass-highlight")}>
      <div className="flex items-start gap-4">
        <IconTile icon={icon} tone={tone} size="lg" variant="solid" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[16.5px] font-semibold text-white" title={info}>
            {label}
          </div>
          <div className="mt-1.5 flex items-end justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <span className="tnum text-[30px] leading-none font-bold tracking-[-0.01em] text-white">{value}</span>
              {DeltaIcon && delta !== null && (
                <span className={cn("tnum inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[14px] font-bold whitespace-nowrap", deltaStyle)} title={period}>
                  <DeltaIcon className="size-3.5" strokeWidth={3} aria-hidden />
                  {delta === 0 ? "no change" : `${delta > 0 ? "+" : ""}${delta}${deltaUnit}`}
                </span>
              )}
            </div>
            <Sparkline values={spark} color={sparkColor} className="-mb-1 h-11 w-[104px] shrink-0" />
          </div>
          <div className="mt-2 text-[13px] text-[#dbe4ec]" title={spark.length >= 2 ? period : "The trend builds with each analysis run"}>
            {sub}
          </div>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ visibility trend

function VisibilityCard({ data, health }: { data: Overview; health: Health | null }) {
  const [mode, setMode] = useState<"seo" | "aeo">("seo");
  const rows = data.trend.filter((m) => m[mode]);
  const dayCount: Record<string, number> = {};
  rows.forEach((m) => (dayCount[fmtDay(m.date)] = (dayCount[fmtDay(m.date)] ?? 0) + 1));
  const points: TrendPoint[] = rows.map((m) => {
    const v = m[mode]!;
    const day = fmtDay(m.date);
    return {
      label: dayCount[day] > 1 ? `${day} #${m.run_id}` : day,
      ours: v.ours,
      avg: v.competitor_avg,
      top: v.top_competitor,
      topDomain: v.top_domain,
      sample: v.sample,
    };
  });
  const unit = mode === "seo" ? "tracked searches" : "AI answers";
  const provider =
    health?.serp_provider === "dataforseo" ? "Google organic via DataForSEO" : health?.serp_provider === "claude_web_search" ? "live web search via Claude" : null;

  return (
    <Card className="flex flex-col">
      <CardHeader
        icon={ChartColumnIncreasing}
        tone="green"
        title="Search Visibility Trend"
        info={
          mode === "seo"
            ? "Share of tracked searches where each site ranks in the top 10, per analysis run."
            : "Share of buyer questions where the AI answer mentions or cites each site, per analysis run."
        }
        action={
          <div className="flex rounded-[11px] border border-[rgba(140,175,215,0.28)] bg-[rgba(4,16,30,0.55)] p-[3px]" role="group" aria-label="Search surface">
            {(
              [
                { id: "seo", label: "Search (SEO)", icon: null },
                { id: "aeo", label: "AI Search (AEO)", icon: Sparkles },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setMode(t.id)}
                aria-pressed={mode === t.id}
                className={cn(
                  "flex items-center gap-1.5 rounded-[9px] px-4 py-[7px] text-[14px] whitespace-nowrap transition-colors",
                  mode === t.id
                    ? "bg-[#064b39] font-semibold text-white shadow-[inset_0_0_0_1px_rgba(70,220,140,0.75),0_0_12px_-4px_rgba(46,224,124,0.6)]"
                    : "font-medium text-[#dbe4ec] hover:text-white",
                )}
              >
                {t.icon && <t.icon className="size-4 text-[#b18cff]" aria-hidden />}
                {t.label}
              </button>
            ))}
          </div>
        }
      />
      <div className="flex flex-1 flex-col px-[18px] pb-4">
        {points.length > 0 && (
          <Legend
            className="mt-1 mb-0 pl-14"
            items={[
              { label: "My Own Cottage", color: TREND.ours },
              { label: "Competitor Average", color: TREND.avg },
              { label: "Top Competitor", color: TREND.top },
            ]}
          />
        )}
        {points.length >= 2 ? (
          <VisibilityTrendChart points={points} unit={unit} />
        ) : points.length === 1 ? (
          <div className="flex flex-1 flex-col justify-center">
            <VisibilitySnapshot point={points[0]} />
            <p className="mt-3 text-xs text-ink-3">
              One measurement in this period ({points[0].sample} {unit}, {points[0].label}). The trend line builds with each run; weekly scheduled runs are part of the production setup.
            </p>
          </div>
        ) : (
          <EmptyState
            className="flex-1"
            icon={mode === "seo" ? Search : Sparkles}
            title={mode === "seo" ? "No search-result data in this period" : "No AI answer checks in this period"}
            action={
              health && !health.ai_enabled ? (
                <Link href="/integrations">
                  <Button variant="secondary">Connect data sources</Button>
                </Link>
              ) : (
                <Link href="/analyze">
                  <Button variant="secondary">Run an analysis</Button>
                </Link>
              )
            }
          >
            {health && !health.ai_enabled
              ? mode === "seo"
                ? "Live rankings need a search provider: an Anthropic API key (Claude web search) or DataForSEO credentials."
                : "AEO checks ask an AI assistant the questions buyers ask. They need an Anthropic API key."
              : mode === "seo"
                ? "Run an analysis with live SERP checks to measure who ranks for your buyers' searches."
                : "Run an analysis with AEO checks on to see whether AI assistants recommend you."}
          </EmptyState>
        )}
        {points.length > 0 && mode === "seo" && provider && <p className="mt-2 text-[11px] text-ink-3">Rankings collected with {provider}.</p>}
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ AI recommendations

function RecommendationsCard({ data }: { data: Overview }) {
  const recs = data.recommendations;
  const byAi = recs[0]?.generated_by === "ai";
  return (
    <Card className="flex flex-col">
      <CardHeader
        icon={Sparkles}
        tone="amber"
        title="AI Strategic Recommendations"
        description={
          recs.length
            ? `${byAi ? "Claude strategy" : "Rule-based plan (connect Claude for the AI strategy)"} · analysis #${data.latest_run?.id}`
            : undefined
        }
        action={<ViewAll href="/recommendations" />}
      />
      {recs.length ? (
        <ol className="flex flex-1 flex-col px-[14px] pb-2.5">
          {recs.map((r) => (
            <li key={r.rank} className="border-t border-[rgba(130,170,215,0.14)] first:border-t-0">
              <Link href={`/recommendations?rank=${r.rank}`} className="group flex items-center gap-3.5 rounded-xl px-1.5 py-[9px] hover:bg-white/[0.035]">
                <span
                  className={cn(
                    "tnum flex size-[30px] shrink-0 items-center justify-center rounded-md text-[15px] font-bold text-white",
                    r.priority === "high"
                      ? "bg-[linear-gradient(180deg,#1a9255,#107443)] shadow-[inset_0_0_0_1px_rgba(110,240,170,0.35)]"
                      : "bg-[linear-gradient(180deg,#53709a,#3f5878)] shadow-[inset_0_0_0_1px_rgba(170,200,240,0.3)]",
                  )}
                >
                  {r.rank}
                </span>
                <PageArt pageType={r.page_type} />
                <div className="min-w-0 flex-1">
                  <div className="line-clamp-1 text-[15.5px] font-semibold text-white">{r.title}</div>
                  <div className="line-clamp-1 mt-0.5 text-[13.5px] text-[#c3cfdb]">{r.why || `Target: ${r.target_keyword}`}</div>
                </div>
                <PriorityPill priority={r.priority} />
                <ArrowRight className="size-5 shrink-0 text-[#dbe4ec] transition-transform group-hover:translate-x-0.5 group-hover:text-white" aria-hidden />
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <div className="px-5 pb-5">
          <EmptyState title="No recommendations in the latest run" />
        </div>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ content gaps

function ContentGapCard({ data }: { data: Overview }) {
  const themes = data.content_gaps.slice(0, 5);
  return (
    <Card>
      <CardHeader icon={Layers} tone="green" title="Content Gap Analysis" action={<ViewAll href="/gaps" label="View Details" tone="blue" />} />
      <div className="px-5 pb-5">
        {themes.length ? (
          <>
            <ul className="space-y-[20px] pt-2">
              {themes.map((t) => (
                <li
                  key={t.id}
                  className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_44px] items-center gap-4"
                  title={`${t.uncovered} of ${t.keywords} keyword opportunities have no matching page. Strongest: “${t.top_keyword}”`}
                >
                  <span className="truncate text-[15px] text-white">{t.label}</span>
                  <GapBar value={t.gap_pct} />
                  <span className="tnum text-right text-[15px] text-[#dbe4ec]">{t.gap_pct}%</span>
                </li>
              ))}
            </ul>
            <p className="mt-5 text-[11px] leading-4 text-ink-3">
              Share of buyer searches in each theme with no matching page on your site (latest run, {themes.reduce((a, t) => Math.max(a, t.keywords), 0)} keywords in the largest theme).
            </p>
          </>
        ) : (
          <EmptyState title="No themed keywords yet" />
        )}
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ keyword opportunities

function Dots({ n }: { n: number }) {
  return (
    <span className="tracking-[2px]" title={`Relative demand estimate: ${n} of 5`}>
      <span className="text-[#6ee7a0]">{"●".repeat(n)}</span>
      <span className="text-white/20">{"●".repeat(Math.max(0, 5 - n))}</span>
    </span>
  );
}

function KeywordCard({ data }: { data: Overview }) {
  const rows = data.top_keywords.slice(0, 5);
  const measured = rows.some((r) => r.volume !== null);
  return (
    <Card>
      <CardHeader icon={Search} tone="blue" title="Top Keyword Opportunities" action={<ViewAll href="/keywords" />} />
      <div className="overflow-x-auto pb-3">
        <table className="w-full table-fixed text-[15px]">
          <thead>
            <tr className="text-[13.5px] text-[#dbe4ec]">
              <th className="px-5 py-2 text-left font-semibold">Keyword</th>
              <th className="w-[100px] px-2 py-2 text-right font-semibold whitespace-nowrap" title={measured ? "Monthly searches (DataForSEO)" : "Relative estimate; connect DataForSEO for measured volume"}>
                {measured ? "Search Volume" : "Demand est."}
              </th>
              <th className="w-[104px] px-2 py-2 text-center font-semibold">Competition</th>
              <th className="w-[106px] py-2 pr-4 pl-2 text-right font-semibold">Opportunity</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((k) => (
              <tr key={k.keyword} className="border-t border-[rgba(130,170,215,0.14)]">
                <td className="px-5 py-2.5">
                  <div className="line-clamp-2 font-medium break-words text-ink" title={`${k.keyword} · ${k.intent} · ${k.region_name}`}>
                    {k.keyword}
                  </div>
                </td>
                <td className="tnum px-2 py-2.5 text-right whitespace-nowrap">{k.volume !== null ? k.volume.toLocaleString() : <Dots n={k.demand_estimate} />}</td>
                <td className="px-2 py-2.5 text-center">
                  <span
                    title={
                      k.competition_basis === "serp"
                        ? "From the live search results (directories, forums and tracked competitors in the top 10)"
                        : k.competition_basis === "difficulty"
                          ? "From keyword difficulty"
                          : "Estimated from how many competitors cover the topic (no SERP check yet)"
                    }
                  >
                    <Pill tone={k.competition_level === "Low" ? "good" : k.competition_level === "Medium" ? "warning" : "critical"}>{k.competition_level}</Pill>
                  </span>
                </td>
                <td className="py-2.5 pr-4 pl-2 text-right">
                  <ScoreChip score={k.score} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ competitors

function CompetitorCard({ data }: { data: Overview }) {
  const rows = data.competitors;
  const hasSeo = rows.some((r) => r.seo_visibility !== null);
  return (
    <Card className="lg:col-span-2 2xl:col-span-1">
      <CardHeader icon={Users} tone="teal" title="Competitor Overview" action={<ViewAll href="/competitors" />} />
      <div className="overflow-x-auto pb-3">
        <table className="w-full table-fixed text-[15px]">
          <thead>
            <tr className="text-[13.5px] text-[#dbe4ec]">
              <th className="px-5 py-2 text-left font-semibold">Competitor</th>
              <th className="w-[72px] px-2 py-2 text-right font-semibold" title="Top-10 share of tracked searches in the latest run">
                Visibility
              </th>
              <th className="w-[60px] px-2 py-2 text-right font-semibold" title="Share of the market's key topics (from the crawl) the site covers">
                Topics
              </th>
              <th className="w-[92px] px-5 py-2 text-right font-semibold" title="Pages crawled; arrow = change since the previous crawl">
                Pages
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.domain}
                className={cn(
                  "border-t border-white/[0.06]",
                  r.is_ours && "bg-[linear-gradient(90deg,#1b763f_0%,#217a4a_55%,#2d8457_100%)] shadow-[0_0_18px_-6px_rgba(46,224,124,0.7)]",
                )}
              >
                <td className="px-5 py-2.5">
                  <div className={cn("flex items-center gap-2", r.is_ours ? "font-bold text-white" : "font-medium text-ink")} title={r.domain}>
                    {r.is_ours && <House className="size-6 shrink-0 text-white" strokeWidth={2.2} aria-hidden />}
                    <span className="min-w-0 break-words">{r.is_ours ? data.project.name : r.domain}</span>
                  </div>
                </td>
                <td className="tnum px-2 py-2.5 text-right font-semibold">{r.seo_visibility !== null ? `${Math.round(r.seo_visibility)}%` : <span className="text-ink-3" title={hasSeo ? "" : "No SERP data in the latest run"}>—</span>}</td>
                <td className="tnum px-2 py-2.5 text-right">{r.topic_coverage !== null ? `${r.topic_coverage}%` : <span className="text-ink-3">—</span>}</td>
                <td className="tnum px-5 py-2.5 text-right whitespace-nowrap">
                  {r.blocked_reason ? (
                    <span title={r.blocked_reason}>
                      <Status kind="warning" label="Blocked" />
                    </span>
                  ) : (
                    <>
                      {r.pages}
                      {r.pages_delta !== null && r.pages_delta !== 0 && (
                        <span className={cn("ml-1.5 text-xs font-bold", r.pages_delta > 0 ? "text-[#6ee7a0]" : "text-[#fca5a5]")}>
                          {r.pages_delta > 0 ? "↑" : "↓"}
                          {Math.abs(r.pages_delta)}
                        </span>
                      )}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!hasSeo && <p className="px-5 pb-4 text-[11px] text-ink-3">Visibility fills in once live SERP data is collected.</p>}
    </Card>
  );
}
