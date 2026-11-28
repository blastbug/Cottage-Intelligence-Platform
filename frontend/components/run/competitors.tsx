"use client";

import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import type { Snapshot } from "@/lib/api";
import { fmtDate, shortUrl } from "@/lib/api";
import { Badge, Card, CardBody, CardHeader, cn, Table, Td, Th } from "@/components/ui";

export function CompetitorsTab({ data }: { data: Snapshot[] }) {
  const [domain, setDomain] = useState(data.find((s) => !s.is_ours)?.domain ?? data[0]?.domain);
  const snap = data.find((s) => s.domain === domain) ?? data[0];
  if (!snap) return null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        {data.map((s) => (
          <button
            key={s.domain}
            onClick={() => setDomain(s.domain)}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-sm",
              s.domain === snap.domain ? "border-brand bg-brand-soft font-medium text-brand" : "border-border text-ink-2 hover:bg-surface-2",
            )}
          >
            {s.domain}
            {s.is_ours && " (you)"} <span className="tnum text-xs text-ink-3">{s.pages_count}</span>
          </button>
        ))}
      </div>

      {snap.stats.blocked_reason && (
        <Card className="flex items-start gap-2 px-5 py-4 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" style={{ color: "var(--warning)" }} aria-hidden />
          <div>
            <div className="font-medium">{snap.domain} was not analyzed: {snap.stats.blocked_reason}.</div>
            <div className="mt-0.5 text-ink-2">
              The crawler respects sites that refuse automated access. This competitor is left out of the gap analysis.
              Its search rankings are still captured in the SERP data.
            </div>
          </div>
        </Card>
      )}

      {snap.diff ? (
        <Card>
          <CardHeader title="Changes since the previous crawl" description={`Compared with the crawl of ${fmtDate(snap.diff.previous_at)}`} />
          <CardBody className="grid gap-5 md:grid-cols-3">
            <DiffList title={`New pages (${snap.diff.new_count})`} items={snap.diff.new_pages.map((p) => ({ url: p.url, label: p.title }))} />
            <DiffList
              title={`Changed pages (${snap.diff.changed_count})`}
              items={snap.diff.changed_pages.map((p) => ({
                url: p.url,
                label: `${p.title}${p.word_delta ? ` (${p.word_delta > 0 ? "+" : ""}${p.word_delta} words)` : ""}`,
              }))}
            />
            <DiffList title={`Removed pages (${snap.diff.removed_count})`} items={snap.diff.removed_pages.map((p) => ({ url: p.url, label: p.title }))} />
          </CardBody>
        </Card>
      ) : (
        <Card className="px-5 py-4 text-sm text-ink-2">
          First crawl of {snap.domain}. Run another analysis later to see what this site adds or changes.
        </Card>
      )}

      <Card>
        <CardHeader
          title={`Crawled pages: ${snap.domain}`}
          description={`${snap.pages_count} pages · ${snap.stats.sitemap_urls ?? 0} URLs in sitemap · ${snap.stats.blocked_by_robots ?? 0} skipped by robots.txt · ${snap.stats.boilerplate_fragments ?? 0} site-wide boilerplate fragments removed`}
        />
        <Table>
          <thead>
            <tr>
              <Th>Page</Th>
              <Th>Type</Th>
              <Th className="text-right">Words</Th>
              <Th>Signals</Th>
              <Th>Places</Th>
            </tr>
          </thead>
          <tbody>
            {snap.pages.map((p) => (
              <tr key={p.url}>
                <Td className="max-w-md">
                  <a href={p.url} target="_blank" rel="noreferrer" className="block truncate font-medium hover:underline">
                    {p.title || shortUrl(p.url)}
                  </a>
                  <div className="truncate text-xs text-ink-2">{shortUrl(p.url)}</div>
                </Td>
                <Td>
                  <Badge>{p.page_type}</Badge>
                </Td>
                <Td className={cn("tnum text-right", p.word_count < 300 && "text-ink-2")}>{p.word_count.toLocaleString()}</Td>
                <Td>
                  <div className="flex flex-wrap gap-1">
                    {p.has_faq && <Badge tone="brand">FAQ</Badge>}
                    {p.schema_types.slice(0, 3).map((s) => (
                      <Badge key={s}>{s}</Badge>
                    ))}
                    {!p.meta_description && <Badge tone="critical">no meta</Badge>}
                    {!p.h1 && <Badge tone="critical">no H1</Badge>}
                  </div>
                </Td>
                <Td className="text-xs text-ink-2">{p.places.join(", ")}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}

function DiffList({ title, items }: { title: string; items: { url: string; label: string }[] }) {
  return (
    <div>
      <div className="mb-2 text-xs font-medium tracking-wide text-ink-2 uppercase">{title}</div>
      {items.length ? (
        <ul className="space-y-1.5 text-sm">
          {items.slice(0, 10).map((i) => (
            <li key={i.url} className="truncate">
              <a href={i.url} target="_blank" rel="noreferrer" className="hover:underline">
                {i.label || shortUrl(i.url)}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-3">None</p>
      )}
    </div>
  );
}
