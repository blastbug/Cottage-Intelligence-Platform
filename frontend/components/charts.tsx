"use client";

import * as React from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ScoreBreakdown } from "@/lib/api";
import { cn } from "./ui";

/** Categorical palette, validated for the dark surface (#0f2329). Index 0 is always "your site". */
export const SERIES = ["#1fb85a", "#338ced", "#e76624", "#9887ef", "#d28e05", "#e24d8b", "#00a3c4", "#eb6263"];
export const OURS = SERIES[0];
// Trend colours as in the approved mockup: green (you), blue (competitor average), slate gray (top competitor).
export const TREND = { ours: "#2ee07c", avg: "#2f86eb", top: "#8f9bb3" };
const GRID = "rgba(150,185,220,0.09)";
const AXIS = "rgba(150,185,220,0.2)";
const MUTED = "#34506b";
const SURFACE = "#0b1f30";

const axisTick = { fill: "#c3cfdb", fontSize: 13 };

function TooltipShell({ title, rows }: { title: string; rows: { label: string; value: string; color?: string }[] }) {
  return (
    <div className="viz-tooltip">
      <div className="mb-1 font-semibold">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-ink-2">
            {r.color && <span className="inline-block size-2 rounded-full" style={{ background: r.color }} />}
            {r.label}
          </span>
          <span className="tnum font-semibold">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ legend

export function Legend({ items, className }: { items: { label: string; color: string }[]; className?: string }) {
  return (
    <ul className={cn("mb-2 flex flex-wrap gap-x-6 gap-y-1 text-[13.5px] text-[#dbe4ec]", className)}>
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-2">
          <span className="inline-block size-3.5 rounded-full" style={{ background: i.color, boxShadow: `0 0 6px ${i.color}` }} aria-hidden />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

// ------------------------------------------------------------------ KPI sparkline

export function Sparkline({ values, color, className }: { values: number[]; color: string; className?: string }) {
  const id = React.useId().replace(/:/g, "");
  if (values.length < 2) return null;
  const data = values.map((v, i) => ({ i, v }));
  return (
    <div className={cn("glow-line h-12 w-32", className)} style={{ ["--glow" as string]: color }} aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 4, right: 3, bottom: 2, left: 2 }}>
          <defs>
            <linearGradient id={`${id}-sp`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity={0.35} />
              <stop offset="1" stopColor={color} stopOpacity={0} />
            </linearGradient>
            <linearGradient id={`${id}-st`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor={color} stopOpacity={0.45} />
              <stop offset="1" stopColor={color} stopOpacity={1} />
            </linearGradient>
          </defs>
          <YAxis hide domain={["dataMin - 1", "dataMax + 1"]} />
          <Area type="monotone" dataKey="v" stroke={`url(#${id}-st)`} strokeWidth={2.6} fill={`url(#${id}-sp)`} dot={false} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

// ------------------------------------------------------------------ visibility trend (ours vs competitor avg vs top competitor)

export interface TrendPoint {
  label: string;
  ours: number;
  avg: number | null;
  top: number | null;
  topDomain: string | null;
  sample: number;
}

export function VisibilityTrendChart({
  points,
  unit,
  height = 292,
}: {
  points: TrendPoint[];
  unit: string; // e.g. "tracked searches" / "AI answers"
  height?: number;
}) {
  const id = React.useId().replace(/:/g, "");
  const last = points.length - 1;
  const delta = points.length > 1 ? Math.round((points[last].ours - points[0].ours) * 10) / 10 : null;

  const callout = (props: { x?: number | string; y?: number | string; index?: number; value?: unknown }) => {
    if (props.index !== last || props.x === undefined || props.y === undefined) return <g />;
    const x = Number(props.x);
    const y = Number(props.y);
    const v = Number(props.value);
    const w = delta === null ? 62 : 128;
    const bx = Math.max(4, x - w + 14);
    const by = y - 52;
    return (
      <g>
        <circle cx={x} cy={y} r={13} fill={TREND.ours} opacity={0.25} />
        <circle cx={x} cy={y} r={7} fill={TREND.ours} stroke="#ffffff" strokeWidth={2.5} />
        <rect x={bx} y={by} width={w} height={32} rx={9} fill="rgba(5,26,32,0.95)" stroke={TREND.ours} strokeWidth={1.5} />
        <path d={`M${x - 8} ${by + 32} L${x} ${by + 41} L${x + 2} ${by + 32}`} fill="rgba(5,26,32,0.95)" stroke={TREND.ours} strokeWidth={1.5} strokeLinejoin="round" />
        <rect x={x - 7} y={by + 30} width={8} height={3} fill="rgba(5,26,32,0.95)" />
        <text x={bx + 12} y={by + 21} fill="#ffffff" fontSize={15} fontWeight={800}>
          {`${Math.round(v)}%`}
        </text>
        {delta !== null && (
          <text x={bx + 58} y={by + 21} fill={delta >= 0 ? "#4ef08f" : "#ff9b9b"} fontSize={13} fontWeight={700}>
            {`${delta >= 0 ? "↑ +" : "↓ "}${delta} pp`}
          </text>
        )}
      </g>
    );
  };

  return (
    <div style={{ height }} role="img" aria-label={`Visibility over time: your site versus competitor average and top competitor, share of ${unit}`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={points} margin={{ top: 50, right: 22, bottom: 0, left: -4 }}>
          <defs>
            <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#22c86c" stopOpacity={0.72} />
              <stop offset="0.55" stopColor="#14a058" stopOpacity={0.38} />
              <stop offset="1" stopColor="#0d6b4a" stopOpacity={0.08} />
            </linearGradient>
            <linearGradient id={`${id}-avg`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={TREND.avg} stopOpacity={0.42} />
              <stop offset="1" stopColor={TREND.avg} stopOpacity={0.04} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tick={axisTick} axisLine={{ stroke: AXIS }} tickLine={false} padding={{ left: 12, right: 12 }} />
          <YAxis domain={[0, 100]} ticks={[0, 20, 40, 60, 80, 100]} tickFormatter={(v) => `${v}%`} tick={axisTick} axisLine={false} tickLine={false} width={48} />
          <Tooltip
            cursor={{ stroke: AXIS, strokeWidth: 1 }}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as TrendPoint;
              return (
                <TooltipShell
                  title={`${label} · ${p.sample} ${unit}`}
                  rows={[
                    { label: "My Own Cottage", value: `${p.ours}%`, color: TREND.ours },
                    ...(p.avg !== null ? [{ label: "Competitor average", value: `${p.avg}%`, color: TREND.avg }] : []),
                    ...(p.top !== null ? [{ label: `Top: ${p.topDomain}`, value: `${p.top}%`, color: TREND.top }] : []),
                  ]}
                />
              );
            }}
          />
          <Line type="monotone" dataKey="top" stroke={TREND.top} strokeWidth={2.4} dot={{ r: 3.5, fill: TREND.top, stroke: TREND.top, strokeWidth: 0 }} activeDot={{ r: 5 }} connectNulls isAnimationActive={false} />
          <Area type="monotone" dataKey="avg" stroke={TREND.avg} strokeWidth={2.4} fill={`url(#${id}-avg)`} dot={{ r: 3.5, fill: TREND.avg, stroke: TREND.avg, strokeWidth: 0 }} activeDot={{ r: 5 }} connectNulls isAnimationActive={false} />
          <Area
            type="monotone"
            dataKey="ours"
            stroke={TREND.ours}
            strokeWidth={2.8}
            fill={`url(#${id}-fill)`}
            dot={{ r: 3.5, fill: TREND.ours, stroke: TREND.ours, strokeWidth: 0 }}
            activeDot={{ r: 6 }}
            isAnimationActive={false}
            label={callout}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/** One measurement only: compare the three series as labelled bars instead of a one-point line. */
export function VisibilitySnapshot({ point }: { point: TrendPoint }) {
  const rows = [
    { label: "My Own Cottage", value: point.ours, color: TREND.ours },
    ...(point.avg !== null ? [{ label: "Competitor average", value: point.avg, color: TREND.avg }] : []),
    ...(point.top !== null ? [{ label: `Top competitor · ${point.topDomain}`, value: point.top, color: TREND.top }] : []),
  ];
  return (
    <div className="space-y-4 py-2">
      {rows.map((r) => (
        <div key={r.label}>
          <div className="mb-1.5 flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 text-ink">
              <span className="inline-block size-3 rounded-full" style={{ background: r.color }} aria-hidden />
              {r.label}
            </span>
            <span className="tnum font-bold">{r.value}%</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-white/[0.06]">
            <div className="h-full rounded-full" style={{ width: `${Math.max(1, r.value)}%`, background: r.color }} />
          </div>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ simple gap / share bar

export function GapBar({ value, className }: { value: number; className?: string }) {
  return (
    <div className={cn("h-[15px] w-full overflow-hidden rounded-full bg-[#2a3e56]", className)}>
      <div
        className="h-full rounded-full"
        style={{ width: `${Math.max(2, Math.min(100, value))}%`, background: "linear-gradient(90deg, #2bd673 0%, #3cf888 100%)", boxShadow: "0 0 10px rgba(60,248,136,0.45)" }}
      />
    </div>
  );
}

// ------------------------------------------------------------------ horizontal bar, one measure, "ours" highlighted

export function DomainBarChart({
  data,
  valueLabel,
  format = (v: number) => v.toLocaleString(),
  height,
}: {
  data: { domain: string; value: number; is_ours: boolean }[];
  valueLabel: string;
  format?: (v: number) => string;
  height?: number;
}) {
  const h = height ?? Math.max(120, data.length * 36 + 24);
  return (
    <div style={{ height: h }} role="img" aria-label={`${valueLabel} by domain`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 52, bottom: 4, left: 4 }} barCategoryGap={8}>
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis type="number" tick={axisTick} axisLine={{ stroke: AXIS }} tickLine={false} />
          <YAxis type="category" dataKey="domain" width={160} tick={axisTick} axisLine={false} tickLine={false} />
          <Tooltip
            cursor={{ fill: "rgba(255,255,255,0.04)" }}
            content={({ active, payload }) =>
              active && payload?.length ? (
                <TooltipShell
                  title={String(payload[0].payload.domain) + (payload[0].payload.is_ours ? " (you)" : "")}
                  rows={[{ label: valueLabel, value: format(Number(payload[0].value)) }]}
                />
              ) : null
            }
          />
          <Bar dataKey="value" barSize={16} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            {data.map((d) => (
              <Cell key={d.domain} fill={d.is_ours ? TREND.ours : MUTED} />
            ))}
            <LabelList dataKey="value" position="right" formatter={(v: unknown) => format(Number(v))} style={{ fill: "#c3cfdb", fontSize: 12 }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ------------------------------------------------------------------ column chart, single series

export function ColumnChart({
  data,
  xKey,
  yKey,
  valueLabel,
  height = 190,
  format = (v: number) => v.toLocaleString(),
}: {
  data: Record<string, string | number>[];
  xKey: string;
  yKey: string;
  valueLabel: string;
  height?: number;
  format?: (v: number) => string;
}) {
  return (
    <div style={{ height }} role="img" aria-label={valueLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 20, right: 8, bottom: 0, left: -18 }}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey={xKey} tick={axisTick} axisLine={{ stroke: AXIS }} tickLine={false} />
          <YAxis tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} />
          <Tooltip
            cursor={{ fill: "rgba(255,255,255,0.04)" }}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <TooltipShell title={String(label)} rows={[{ label: valueLabel, value: format(Number(payload[0].value)) }]} />
              ) : null
            }
          />
          <Bar dataKey={yKey} fill={TREND.ours} barSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
            <LabelList dataKey={yKey} position="top" formatter={(v: unknown) => format(Number(v))} style={{ fill: "#c3cfdb", fontSize: 12 }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ------------------------------------------------------------------ multi-series line (history)

export function HistoryLineChart({
  series,
  metricLabel,
  height = 260,
  xOrder,
}: {
  series: { name: string; color: string; points: { x: string; y: number }[] }[];
  metricLabel: string;
  height?: number;
  /** Explicit x-axis order; otherwise first-seen order. */
  xOrder?: string[];
}) {
  const xs = xOrder ?? Array.from(new Set(series.flatMap((s) => s.points.map((p) => p.x))));
  const data = xs.map((x) => {
    const row: Record<string, string | number | null> = { x };
    for (const s of series) row[s.name] = s.points.find((p) => p.x === x)?.y ?? null;
    return row;
  });
  return (
    <div>
      <Legend items={series.map((s) => ({ label: s.name, color: s.color }))} />
      <div style={{ height }} role="img" aria-label={`${metricLabel} over time by domain`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: -12 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey="x" tick={axisTick} axisLine={{ stroke: AXIS }} tickLine={false} padding={{ left: 12, right: 12 }} />
            <YAxis tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} />
            <Tooltip
              cursor={{ stroke: AXIS, strokeWidth: 1 }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <TooltipShell
                    title={String(label)}
                    rows={payload
                      .filter((p) => p.value !== null && p.value !== undefined)
                      .map((p) => ({ label: String(p.dataKey), value: Number(p.value).toLocaleString(), color: String(p.color) }))}
                  />
                ) : null
              }
            />
            {series.map((s) => (
              <Line
                key={s.name}
                type="monotone"
                dataKey={s.name}
                stroke={s.color}
                strokeWidth={2}
                dot={{ r: 4, fill: s.color, stroke: SURFACE, strokeWidth: 2 }}
                activeDot={{ r: 6, stroke: SURFACE, strokeWidth: 2 }}
                connectNulls
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ score breakdown: thin segmented bar

export const SCORE_PARTS = [
  { key: "demand", label: "Demand", color: SERIES[1] },
  { key: "gap", label: "Content gap", color: SERIES[2] },
  { key: "intent", label: "Buyer intent", color: SERIES[3] },
  { key: "competition", label: "Weak competition", color: SERIES[4] },
  { key: "regional", label: "Regional fit", color: SERIES[5] },
] as const;

export function ScoreBreakdownBar({ breakdown, score }: { breakdown: ScoreBreakdown; score: number }) {
  const parts = SCORE_PARTS.map((p) => {
    const raw = breakdown[p.key as keyof ScoreBreakdown] as number;
    const weight = breakdown.weights?.[p.key] ?? 0;
    return { ...p, raw, weight, points: raw * weight };
  });
  const label = parts.map((p) => `${p.label} ${p.points.toFixed(1)} pts`).join(", ");
  return (
    <div className="flex w-full items-center gap-2" aria-label={`Score ${score}: ${label}`} role="img">
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
        {parts.map((p, i) =>
          p.points > 0 ? (
            <div
              key={p.key}
              title={`${p.label}: ${p.raw.toFixed(0)}/100 × ${p.weight} = ${p.points.toFixed(1)} pts`}
              style={{ width: `${p.points}%`, background: p.color, marginLeft: i === 0 ? 0 : 2 }}
            />
          ) : null,
        )}
      </div>
    </div>
  );
}

export function ScoreBreakdownTable({ breakdown }: { breakdown: ScoreBreakdown }) {
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-ink-2">
          <th className="py-1 text-left font-semibold">Component</th>
          <th className="py-1 text-right font-semibold">Raw (0–100)</th>
          <th className="py-1 text-right font-semibold">Weight</th>
          <th className="py-1 text-right font-semibold">Points</th>
        </tr>
      </thead>
      <tbody className="tnum">
        {SCORE_PARTS.map((p) => {
          const raw = breakdown[p.key as keyof ScoreBreakdown] as number;
          const w = breakdown.weights?.[p.key] ?? 0;
          return (
            <tr key={p.key} className="border-t border-border">
              <td className="py-1.5">
                <span className="flex items-center gap-1.5">
                  <span className="inline-block size-2 rounded-full" style={{ background: p.color }} aria-hidden />
                  {p.label}
                  {p.key === "demand" && <span className="text-ink-3">({breakdown.demand_basis === "volume" ? "measured volume" : "estimate"})</span>}
                </span>
              </td>
              <td className="py-1.5 text-right">{raw.toFixed(0)}</td>
              <td className="py-1.5 text-right">{w.toFixed(2)}</td>
              <td className="py-1.5 text-right font-semibold">{(raw * w).toFixed(1)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function ScoreChip({ score }: { score: number }) {
  return (
    <span className="tnum inline-flex min-w-[46px] justify-center rounded-[9px] border border-[rgba(120,245,170,0.28)] bg-[linear-gradient(180deg,#0f8a47,#0a6c3c)] px-2 py-[5px] text-[14px] font-bold text-[#e3fbea] shadow-[0_0_10px_-3px_rgba(46,224,124,0.6)]">
      {score.toFixed(0)}
    </span>
  );
}
