"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, MapPin, Mountain, Search, Trees, Waves } from "lucide-react";
import type { Analysis, Opportunity, Region, Run } from "@/lib/api";
import { api, GAP_LABEL } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { PageHeader } from "@/components/header";
import { LatestRun, RunSource } from "@/components/latest-run";
import { ScoreChip } from "@/components/charts";
import { Badge, Button, Card, CardHeader, EmptyState, ErrorNote, IconTile, type IconTone, Spinner, Table, Td, Th } from "@/components/ui";

const REGION_STYLE: Record<string, { icon: React.ElementType; tone: IconTone }> = {
  ontario: { icon: MapPin, tone: "green" },
  gta: { icon: MapPin, tone: "blue" },
  muskoka: { icon: Trees, tone: "green" },
  georgian_bay: { icon: Waves, tone: "teal" },
  kawarthas: { icon: Waves, tone: "blue" },
  eastern: { icon: MapPin, tone: "purple" },
  southwest: { icon: MapPin, tone: "amber" },
  northern: { icon: Mountain, tone: "violet" },
};

function inRegion(text: string, r: Region): boolean {
  const low = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  return r.places.some((p) => low.includes(` ${p.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `));
}

function Body({ run }: { run: Run }) {
  const d = useApi(() => Promise.all([api.opportunities(run.id), api.analysis(run.id), api.regions()]), [run.id]);
  const [selected, setSelected] = useState<string | null>(null);

  const view = useMemo(() => {
    if (!d.data) return null;
    const [opps, analysis, regions] = d.data as [Opportunity[], Analysis, Region[]];
    return regions.map((r) => {
      const keywords = r.id === "ontario" ? opps : opps.filter((o) => o.region === r.id || inRegion(o.keyword, r));
      const locations = (analysis.locations ?? []).filter((l) => (r.id === "ontario" ? true : l.region === r.id));
      return { region: r, keywords, locations, gaps: locations.filter((l) => l.gap), best: keywords[0]?.score ?? null };
    });
  }, [d.data]);

  if (d.loading && !d.data) return <Spinner />;
  if (d.error) return <ErrorNote error={d.error} />;
  if (!view) return null;
  // Default: the regional market with the most keyword opportunities, else all of Ontario.
  const busiest = [...view].filter((v) => v.region.id !== "ontario").sort((a, b) => b.keywords.length - a.keywords.length)[0];
  const cur = view.find((v) => v.region.id === selected) ?? (busiest?.keywords.length ? busiest : view[0]);

  return (
    <>
      <p className="mb-4 text-xs text-ink-2">
        <RunSource run={run} />
      </p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {view.map((v) => {
          const st = REGION_STYLE[v.region.id] ?? REGION_STYLE.ontario;
          const active = v.region.id === cur.region.id;
          return (
            <button key={v.region.id} onClick={() => setSelected(v.region.id)} className="text-left" aria-pressed={active}>
              <Card variant={active ? "highlight" : "default"} className="h-full p-4 transition-colors hover:border-border-strong">
                <div className="flex items-start gap-3">
                  <IconTile icon={st.icon} tone={st.tone} />
                  <div className="min-w-0">
                    <div className="font-bold text-ink">{v.region.name}</div>
                    <div className="text-xs text-ink-2">Search location: {v.region.serp_city}, ON</div>
                  </div>
                </div>
                <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div>
                    <dt className="text-[11px] text-ink-3">Keywords</dt>
                    <dd className="tnum text-lg font-extrabold">{v.keywords.length}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-ink-3">Location gaps</dt>
                    <dd className="tnum text-lg font-extrabold">{v.gaps.length}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-ink-3">Best score</dt>
                    <dd className="tnum text-lg font-extrabold">{v.best !== null ? v.best.toFixed(0) : "—"}</dd>
                  </div>
                </dl>
              </Card>
            </button>
          );
        })}
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.3fr_1fr]">
        <Card>
          <CardHeader
            icon={Search}
            tone="blue"
            title={`Keyword opportunities · ${cur.region.name}`}
            description={cur.region.id === "ontario" ? "All keywords in the latest run" : `Keywords targeting ${cur.region.name} or naming one of its places`}
            action={
              <Link href={`/analyze?region=${cur.region.id}`}>
                <Button size="sm" variant="secondary">
                  Analyze this region <ArrowRight className="size-3.5" />
                </Button>
              </Link>
            }
          />
          {cur.keywords.length ? (
            <Table>
              <thead>
                <tr>
                  <Th>Keyword</Th>
                  <Th>Type</Th>
                  <Th>Intent</Th>
                  <Th className="text-right">Score</Th>
                </tr>
              </thead>
              <tbody>
                {cur.keywords.slice(0, 15).map((o) => (
                  <tr key={o.id}>
                    <Td className="font-medium">{o.keyword}</Td>
                    <Td>
                      <Badge tone={o.gap_type === "new_page" || o.gap_type === "location_gap" ? "brand" : "neutral"}>{GAP_LABEL[o.gap_type]}</Badge>
                    </Td>
                    <Td className="text-ink-2">{o.intent}</Td>
                    <Td className="text-right">
                      <ScoreChip score={o.score} />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <div className="px-5 pb-5">
              <EmptyState title={`No ${cur.region.name} keywords in this run`}>
                Run an analysis focused on {cur.region.name}: search results are then collected as seen from {cur.region.serp_city}, and keyword discovery
                targets its towns.
              </EmptyState>
            </div>
          )}
        </Card>

        <Card>
          <CardHeader icon={MapPin} tone="teal" title="Places competitors target" description={`Location coverage in ${cur.region.name} from the crawl`} />
          {cur.locations.length ? (
            <Table>
              <thead>
                <tr>
                  <Th>Place</Th>
                  <Th className="text-right">Competitor pages</Th>
                  <Th className="text-right">Your mentions</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody className="tnum">
                {cur.locations.slice(0, 15).map((l) => (
                  <tr key={l.place}>
                    <Td className="font-medium">{l.place}</Td>
                    <Td className="text-right">{l.competitor_dedicated}</Td>
                    <Td className="text-right">{l.our_mentions}</Td>
                    <Td>{l.gap ? <Badge tone="warning">Gap</Badge> : <Badge tone="good">Covered</Badge>}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <div className="px-5 pb-5">
              <EmptyState title="No places detected">None of the crawled pages name a {cur.region.name} town.</EmptyState>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

export default function RegionsPage() {
  return (
    <>
      <PageHeader
        title="Regional Opportunities"
        description="Eight Ontario cottage markets. Each drives where search results are collected from and which towns keyword discovery targets."
      />
      <LatestRun>{(run) => <Body run={run} />}</LatestRun>
    </>
  );
}

