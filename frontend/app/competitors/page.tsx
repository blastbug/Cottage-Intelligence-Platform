"use client";

import { useState } from "react";
import { Activity, Globe, History, Plus, Trash2 } from "lucide-react";
import { api, fmtDate, fmtDay } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Button, Card, CardBody, CardHeader, EmptyState, ErrorNote, Input, Spinner, Table, Td, Th } from "@/components/ui";
import { PageHeader } from "@/components/header";
import { LatestRun } from "@/components/latest-run";
import { CompetitorsTab } from "@/components/run/competitors";
import { HistoryLineChart, SERIES } from "@/components/charts";

type Metric = "pages" | "avg_word_count" | "location_pages" | "pages_with_faq";
const METRICS: { id: Metric; label: string }[] = [
  { id: "pages", label: "Pages crawled" },
  { id: "avg_word_count", label: "Avg words per page" },
  { id: "location_pages", label: "Location pages" },
  { id: "pages_with_faq", label: "Pages with FAQ" },
];

export default function CompetitorsPage() {
  const project = useApi(() => api.project(), []);
  const history = useApi(() => api.history(), []);
  const [url, setUrl] = useState("");
  const [metric, setMetric] = useState<Metric>("pages");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  if (project.loading || history.loading) return <Spinner />;
  if (project.error) return <ErrorNote error={project.error} />;
  const p = project.data!;
  const hist = history.data ?? [];

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fn();
      if (res && typeof res === "object" && "competitors" in res) project.setData(res as typeof p);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  // One x position per analysis run (sites in a run are crawled minutes apart).
  const runIds = Array.from(new Set(hist.flatMap((d) => d.snapshots.map((s) => s.run_id)))).sort((a, b) => a - b);
  const runLabel: Record<number, string> = {};
  for (const id of runIds) {
    const at = hist.flatMap((d) => d.snapshots).find((s) => s.run_id === id)?.created_at;
    runLabel[id] = `#${id} · ${fmtDay(at)}`;
  }
  // Colour follows the entity: fixed order by domain (ours first), never by rank.
  const ordered = [...hist].sort((a, b) => Number(b.is_ours) - Number(a.is_ours) || a.domain.localeCompare(b.domain)).slice(0, 8);
  const series = ordered.map((d, i) => ({
    name: d.is_ours ? `${d.domain} (you)` : d.domain,
    color: SERIES[i],
    points: d.snapshots.map((s) => ({ x: runLabel[s.run_id], y: s[metric] ?? 0 })),
  }));
  const anyRepeat = hist.some((d) => d.snapshots.length > 1);
  const changes = hist
    .flatMap((d) => d.snapshots.filter((s) => s.new || s.changed || s.removed).map((s) => ({ ...s, domain: d.domain })))
    .sort((a, b) => b.snapshot_id - a.snapshot_id);

  return (
    <>
      <PageHeader title="Competitor Analysis" description="Who you compare against, what they publish, and how their sites change between crawls." />

      <div className="grid gap-5">
        <Card>
          <CardHeader icon={Globe} tone="teal" title="Tracked competitors" description="Used by default when you start a new analysis" />
          <CardBody>
            <form
              className="mb-4 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (url.trim()) act(() => api.addCompetitor(url.trim())).then(() => setUrl(""));
              }}
            >
              <Input placeholder="https://competitor.ca" value={url} onChange={(e) => setUrl(e.target.value)} />
              <Button type="submit" loading={busy}>
                <Plus className="size-4" /> Add
              </Button>
            </form>
            <ErrorNote error={error} />
            {p.competitors.length ? (
              <ul className="grid gap-x-6 sm:grid-cols-2">
                {p.competitors.map((c) => (
                  <li key={c.id} className="flex items-center justify-between border-b border-white/[0.06] py-2 text-sm">
                    <div>
                      <div className="font-semibold">{c.domain}</div>
                      <div className="text-xs text-ink-2">{c.start_url}</div>
                    </div>
                    <Button variant="danger" size="sm" onClick={() => act(() => api.deleteCompetitor(c.id))} aria-label={`Remove ${c.domain}`}>
                      <Trash2 className="size-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-2">No competitors yet.</p>
            )}
          </CardBody>
        </Card>
      </div>

      <Card className="mt-5">
        <CardHeader
          icon={History}
          tone="blue"
          title="History"
          description={anyRepeat ? "One point per analysis run" : "Run a second analysis to start building a trend line."}
          action={
            <div className="flex gap-1" role="group" aria-label="Metric">
              {METRICS.map((m) => (
                <Button key={m.id} size="sm" variant={metric === m.id ? "primary" : "ghost"} onClick={() => setMetric(m.id)}>
                  {m.label}
                </Button>
              ))}
            </div>
          }
        />
        <CardBody>
          {hist.length ? (
            <>
              <HistoryLineChart series={series} xOrder={runIds.map((id) => runLabel[id])} metricLabel={METRICS.find((m) => m.id === metric)!.label} />
              <Table className="mt-4">
                <thead>
                  <tr>
                    <Th>Domain</Th>
                    <Th>Crawls</Th>
                    <Th className="text-right">Latest {METRICS.find((m) => m.id === metric)!.label.toLowerCase()}</Th>
                    <Th>Last crawled</Th>
                  </tr>
                </thead>
                <tbody className="tnum">
                  {ordered.map((d) => {
                    const last = d.snapshots[d.snapshots.length - 1];
                    return (
                      <tr key={d.domain}>
                        <Td className={d.is_ours ? "font-medium" : ""}>{d.domain}{d.is_ours && " (you)"}</Td>
                        <Td>{d.snapshots.length}</Td>
                        <Td className="text-right">{(last?.[metric] ?? 0).toLocaleString()}</Td>
                        <Td className="text-ink-2">{fmtDate(last?.created_at)}</Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </>
          ) : (
            <EmptyState title="No crawl history yet" />
          )}
        </CardBody>
      </Card>

      <Card className="mt-5">
        <CardHeader icon={Activity} tone="amber" title="Detected changes" description="New and changed pages found when re-crawling a site" />
        {changes.length ? (
          <Table>
            <thead>
              <tr>
                <Th>Domain</Th>
                <Th>Crawl</Th>
                <Th className="text-right">New</Th>
                <Th className="text-right">Changed</Th>
                <Th className="text-right">Removed</Th>
                <Th>Examples</Th>
              </tr>
            </thead>
            <tbody>
              {changes.slice(0, 30).map((c) => (
                <tr key={c.snapshot_id}>
                  <Td className="font-medium">{c.domain}</Td>
                  <Td className="text-ink-2">{fmtDate(c.created_at)}</Td>
                  <Td className="tnum text-right">{c.new}</Td>
                  <Td className="tnum text-right">{c.changed}</Td>
                  <Td className="tnum text-right">{c.removed}</Td>
                  <Td className="max-w-md text-xs text-ink-2">
                    {[...c.new_pages.map((p) => `+ ${p.title || p.url}`), ...c.changed_pages.map((p) => `~ ${p.title || p.url}`)].slice(0, 3).join(" · ")}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <CardBody className="text-sm text-ink-2">No changes detected yet. Changes appear once a site has been crawled at least twice.</CardBody>
        )}
      </Card>
      <h2 className="mt-8 mb-3 text-lg font-bold">Latest crawl</h2>
      <LatestRun>{(run) => <LatestCrawl runId={run.id} />}</LatestRun>
    </>
  );
}

function LatestCrawl({ runId }: { runId: number }) {
  const snaps = useApi(() => api.runCompetitors(runId), [runId]);
  if (snaps.loading && !snaps.data) return <Spinner />;
  if (snaps.error) return <ErrorNote error={snaps.error} />;
  return <CompetitorsTab data={snaps.data ?? []} />;
}
