"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, Link2, MessageSquareQuote, Sparkles, Users } from "lucide-react";
import { api, fmtDate } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Badge, Button, Card, CardBody, CardHeader, cn, EmptyState, ErrorNote, Spinner, Stat, Status } from "./ui";
import { ColumnChart, DomainBarChart } from "./charts";

export function AeoView() {
  const { data, error, loading } = useApi(() => api.aeo(), []);
  const project = useApi(() => api.project(), []);
  const [open, setOpen] = useState<number | null>(null);

  if (loading) return <Spinner />;
  if (error) return <ErrorNote error={error} />;
  if (!data) return null;

  const latest = data.checks.filter((c) => c.run_id === data.latest_run_id);
  const visible = latest.filter((c) => c.mentioned || c.cited).length;
  const ourDomain = project.data?.our_domain ?? "";

  return (
    <>
      {!data.checks.length ? (
        <EmptyState icon={Sparkles} title="No AEO checks yet" action={<Link href="/analyze"><Button>Run an analysis with AEO on</Button></Link>}>
          Each analysis asks AI the questions Ontario buyers ask (with live web search) and records who gets cited.
        </EmptyState>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat icon={Sparkles} tone="violet" label="Visibility (latest run)" value={`${Math.round((100 * visible) / Math.max(1, latest.length))}%`} sub={`${visible} of ${latest.length} answers`} />
            <Stat icon={MessageSquareQuote} tone="green" label="Mentioned by name" value={latest.filter((c) => c.mentioned).length} sub="brand or domain in the answer" />
            <Stat icon={Link2} tone="blue" label="Cited as a source" value={latest.filter((c) => c.cited).length} sub="your URLs among the sources" />
            <Stat icon={Users} tone="amber" label="Competitors cited" value={Object.keys(data.competitor_mentions).length} sub="tracked competitors appearing" />
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title="Visibility over time" description="Answers mentioning or citing you, per analysis run" />
              <CardBody>
                <ColumnChart
                  data={data.trend.map((t) => ({ run: `#${t.run_id}`, pct: Math.round((100 * t.visible) / Math.max(1, t.questions)) }))}
                  xKey="run"
                  yKey="pct"
                  valueLabel="% of answers"
                  format={(v) => `${v}%`}
                />
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Most-cited sources" description="Domains AI relied on in the latest run; yours in green" />
              <CardBody>
                {data.top_cited_domains.length ? (
                  <DomainBarChart
                    data={data.top_cited_domains.slice(0, 10).map((d) => ({ domain: d.domain, value: d.count, is_ours: d.domain === ourDomain }))}
                    valueLabel="Answers citing"
                  />
                ) : (
                  <p className="text-sm text-ink-2">No sources recorded.</p>
                )}
              </CardBody>
            </Card>
          </div>

          <h2 className="mt-7 mb-3 text-base font-bold">Questions &amp; answers</h2>
          <div className="space-y-2">
            {data.checks.map((c) => {
              const isOpen = open === c.id;
              return (
                <Card key={c.id}>
                  <button className="flex w-full items-center gap-3 px-5 py-3 text-left" onClick={() => setOpen(isOpen ? null : c.id)} aria-expanded={isOpen}>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium">{c.question}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-2">
                        <span>
                          Run #{c.run_id} · {fmtDate(c.created_at)} · {c.engine}
                        </span>
                        {c.competitors_mentioned.map((d) => (
                          <Badge key={d}>{d}</Badge>
                        ))}
                      </div>
                    </div>
                    <Status
                      kind={c.cited ? "good" : c.mentioned ? "good" : "warning"}
                      label={c.cited ? "Cited" : c.mentioned ? "Mentioned" : "Not mentioned"}
                    />
                    <ChevronDown className={cn("size-4 text-ink-2 transition-transform", isOpen && "rotate-180")} />
                  </button>
                  {isOpen && (
                    <div className="border-t border-border px-5 py-4">
                      <p className="text-sm leading-6 whitespace-pre-line">{c.answer_excerpt}</p>
                      {c.cited_domains.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {c.cited_domains.map((d) => (
                            <Badge key={d} tone={d === ourDomain ? "brand" : "neutral"}>
                              {d}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
