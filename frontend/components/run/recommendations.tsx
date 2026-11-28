"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Lightbulb, ShieldAlert, Target, Wrench } from "lucide-react";
import type { Insight, RecommendationsPayload } from "@/lib/api";
import { Badge, Card, CardBody, CardHeader, cn, EmptyState, PriorityPill } from "@/components/ui";
import { PageArt } from "@/components/page-art";
import { ScoreChip } from "@/components/charts";

const INSIGHT_META: Record<Insight["kind"], { label: string; icon: typeof Lightbulb }> = {
  competitor_weakness: { label: "Competitor weakness", icon: Target },
  quick_win: { label: "Quick win", icon: Lightbulb },
  strategy: { label: "Strategy", icon: ShieldAlert },
  technical: { label: "Technical", icon: Wrench },
};

export function RecommendationsTab({ data, initialRank }: { data: RecommendationsPayload; initialRank?: number }) {
  const initial = data.recommendations.find((r) => r.rank === initialRank) ?? data.recommendations[0];
  const [open, setOpen] = useState<number | null>(initial?.id ?? null);
  useEffect(() => {
    if (initialRank) document.getElementById(`rec-${initialRank}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [initialRank]);
  if (!data.recommendations.length) return <EmptyState title="No recommendations in this run" />;

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <div className="space-y-3 lg:col-span-2">
        {data.executive_summary && (
          <Card>
            <CardHeader
              title="Executive summary"
              action={<Badge tone={data.generated_by === "ai" ? "brand" : "neutral"}>{data.generated_by === "ai" ? "AI strategy" : "Rule-based"}</Badge>}
            />
            <CardBody>
              <p className="text-sm leading-6">{data.executive_summary}</p>
            </CardBody>
          </Card>
        )}

        {data.recommendations.map((r) => {
          const isOpen = open === r.id;
          return (
            <Card key={r.id} id={`rec-${r.rank}`} variant={isOpen ? "highlight" : "default"}>
              <button
                className="flex w-full items-center gap-3.5 px-5 py-4 text-left"
                onClick={() => setOpen(isOpen ? null : r.id)}
                aria-expanded={isOpen}
              >
                <span className="tnum flex size-8 shrink-0 items-center justify-center rounded-lg border border-[rgba(47,210,122,0.35)] bg-[rgba(47,210,122,0.14)] text-sm font-extrabold text-[#8ef0b8]">
                  {r.rank}
                </span>
                <PageArt pageType={r.page_type} />
                <div className="min-w-0 flex-1">
                  <div className="text-[15px] font-bold text-ink">{r.title}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-2">
                    <code className="text-ink">{r.slug}</code>
                    <Badge tone={r.kind === "new_page" ? "brand" : "neutral"}>{r.kind === "new_page" ? "New page" : "Improve existing"}</Badge>
                    <Badge>{r.page_type}</Badge>
                    <Badge>{r.region_name}</Badge>
                    <Badge>effort: {r.effort}</Badge>
                  </div>
                </div>
                <PriorityPill priority={r.priority} />
                <ScoreChip score={r.score} />
                <ChevronDown className={cn("size-4 shrink-0 text-ink-2 transition-transform", isOpen && "rotate-180")} />
              </button>
              {isOpen && (
                <div className="grid gap-5 border-t border-border px-5 py-4 md:grid-cols-2">
                  <div className="space-y-4">
                    <Section title="Why build it">
                      <p className="text-sm leading-6">{r.why}</p>
                    </Section>
                    <Section title="Keywords">
                      <div className="flex flex-wrap gap-1.5">
                        <Badge tone="brand">{r.target_keyword}</Badge>
                        {r.secondary_keywords.map((k) => (
                          <Badge key={k}>{k}</Badge>
                        ))}
                      </div>
                    </Section>
                    {r.competitors_to_beat.length > 0 && (
                      <Section title="Competitors to beat">
                        <div className="flex flex-wrap gap-1.5">
                          {r.competitors_to_beat.map((c) => (
                            <Badge key={c}>{c}</Badge>
                          ))}
                        </div>
                      </Section>
                    )}
                  </div>
                  <div className="space-y-4">
                    {r.outline.length > 0 && (
                      <Section title="Page outline (H2s)">
                        <ol className="list-decimal space-y-1 pl-5 text-sm">
                          {r.outline.map((h) => (
                            <li key={h}>{h}</li>
                          ))}
                        </ol>
                      </Section>
                    )}
                    {r.aeo_notes && (
                      <Section title="Make it quotable by AI answer engines">
                        <p className="text-sm leading-6">{r.aeo_notes}</p>
                      </Section>
                    )}
                  </div>
                </div>
              )}
            </Card>
          );
        })}
      </div>

      <div className="space-y-3">
        <h3 className="px-1 text-base font-bold text-ink">Insights</h3>
        {data.insights.map((i) => {
          const meta = INSIGHT_META[i.kind];
          const Icon = meta.icon;
          return (
            <Card key={i.id} className="p-4">
              <div className="flex items-center gap-1.5 text-xs text-ink-2">
                <Icon className="size-3.5" aria-hidden />
                {meta.label}
                {i.competitor && <span className="text-ink-3">· {i.competitor}</span>}
              </div>
              <div className="mt-1.5 text-sm font-bold text-ink">{i.title}</div>
              <p className="mt-1 text-sm leading-6 text-ink-2">{i.detail}</p>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-[11px] font-bold tracking-[0.12em] text-ink-2 uppercase">{title}</div>
      {children}
    </div>
  );
}
