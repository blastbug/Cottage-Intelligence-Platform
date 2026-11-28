"use client";

import { Fragment, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { Opportunity, Region } from "@/lib/api";
import { GAP_LABEL, shortUrl } from "@/lib/api";
import { Badge, Card, cn, EmptyState, Input, Select, Table, Td, Th } from "@/components/ui";
import { Legend, SCORE_PARTS, ScoreBreakdownBar, ScoreBreakdownTable, ScoreChip } from "@/components/charts";

export function OpportunitiesTab({ data, regions }: { data: Opportunity[]; regions: Region[] }) {
  const [region, setRegion] = useState("all");
  const [intent, setIntent] = useState("all");
  const [gap, setGap] = useState("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<number | null>(null);

  const rows = useMemo(
    () =>
      data.filter(
        (o) =>
          (region === "all" || o.region === region) &&
          (intent === "all" || o.intent === intent) &&
          (gap === "all" || o.gap_type === gap) &&
          (!q || o.keyword.includes(q.toLowerCase()) || o.cluster.includes(q.toLowerCase())),
      ),
    [data, region, intent, gap, q],
  );
  const usedRegions = regions.filter((r) => data.some((o) => o.region === r.id));
  const intents = Array.from(new Set(data.map((o) => o.intent)));

  if (!data.length) return <EmptyState title="No opportunities in this run" />;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input placeholder="Search keywords…" value={q} onChange={(e) => setQ(e.target.value)} className="h-9 w-56" />
        <Select value={region} onChange={(e) => setRegion(e.target.value)} className="h-9" aria-label="Region">
          <option value="all">All regions</option>
          {usedRegions.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Select>
        <Select value={intent} onChange={(e) => setIntent(e.target.value)} className="h-9" aria-label="Intent">
          <option value="all">All intents</option>
          {intents.map((i) => (
            <option key={i} value={i}>
              {i}
            </option>
          ))}
        </Select>
        <Select value={gap} onChange={(e) => setGap(e.target.value)} className="h-9" aria-label="Opportunity type">
          <option value="all">All types</option>
          {Object.entries(GAP_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
        <span className="tnum ml-auto text-xs text-ink-2">
          {rows.length} of {data.length} keywords
        </span>
      </div>

      <Card>
        <div className="border-b border-border px-4 pt-3">
          <Legend items={SCORE_PARTS.map((p) => ({ label: p.label, color: p.color }))} />
        </div>
        <Table>
          <thead>
            <tr>
              <Th className="w-6" />
              <Th>Keyword</Th>
              <Th>Type</Th>
              <Th>Demand</Th>
              <Th>Our position</Th>
              <Th className="min-w-48">Score breakdown</Th>
              <Th className="text-right">Score</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((o) => {
              const isOpen = open === o.id;
              return (
                <Fragment key={o.id}>
                  <tr className="cursor-pointer hover:bg-surface-2" onClick={() => setOpen(isOpen ? null : o.id)}>
                    <Td>
                      <ChevronRight className={cn("size-4 text-ink-3 transition-transform", isOpen && "rotate-90")} aria-hidden />
                    </Td>
                    <Td>
                      <div className="font-medium">{o.keyword}</div>
                      <div className="text-xs text-ink-2">
                        {o.cluster} · {o.intent} · {o.region_name}
                      </div>
                    </Td>
                    <Td>
                      <Badge tone={o.gap_type === "new_page" || o.gap_type === "location_gap" ? "brand" : "neutral"}>{GAP_LABEL[o.gap_type]}</Badge>
                    </Td>
                    <Td className="tnum text-xs text-ink-2">
                      {o.volume !== null ? `${o.volume.toLocaleString()}/mo` : `${"●".repeat(o.demand_estimate)}${"○".repeat(5 - o.demand_estimate)} est.`}
                    </Td>
                    <Td className="tnum text-xs">{o.our_position ? `#${o.our_position}` : o.serp_checked ? <span className="text-ink-2">Not listed</span> : <span className="text-ink-3">Not checked</span>}</Td>
                    <Td>
                      <ScoreBreakdownBar breakdown={o.breakdown} score={o.score} />
                    </Td>
                    <Td className="text-right">
                      <ScoreChip score={o.score} />
                    </Td>
                  </tr>
                  {isOpen && (
                    <tr>
                      <td colSpan={7} className="border-b border-border bg-surface-2/50 px-6 py-4">
                        <div className="grid gap-6 md:grid-cols-2">
                          <div>
                            <div className="mb-2 text-xs font-medium tracking-wide text-ink-2 uppercase">Evidence</div>
                            <ul className="list-disc space-y-1 pl-5 text-sm">
                              {o.evidence.map((e) => (
                                <li key={e}>{e}</li>
                              ))}
                            </ul>
                            {o.rationale && <p className="mt-3 text-sm text-ink-2">{o.rationale}</p>}
                            {o.our_best_url && (
                              <p className="mt-3 text-xs text-ink-2">
                                Closest page of ours:{" "}
                                <a href={o.our_best_url} target="_blank" rel="noreferrer" className="text-brand underline underline-offset-2">
                                  {shortUrl(o.our_best_url)}
                                </a>
                              </p>
                            )}
                          </div>
                          <div>
                            <div className="mb-2 text-xs font-medium tracking-wide text-ink-2 uppercase">How the score is built</div>
                            <ScoreBreakdownTable breakdown={o.breakdown} />
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}
