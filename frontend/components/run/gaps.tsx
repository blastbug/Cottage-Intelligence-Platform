"use client";

import { useState } from "react";
import type { Analysis } from "@/lib/api";
import { Badge, Card, CardBody, CardHeader, Table, Td, Th } from "@/components/ui";

function Heat({ n, max }: { n: number; max: number }) {
  if (!n) return <span className="text-ink-3">·</span>;
  const pct = Math.round(12 + 48 * (n / Math.max(1, max)));
  return (
    <span
      className="tnum inline-flex min-w-7 justify-center rounded px-1.5 py-0.5 text-xs font-medium text-ink"
      style={{ background: `color-mix(in srgb, var(--series-1) ${pct}%, transparent)` }}
    >
      {n}
    </span>
  );
}

export function GapsTab({ data }: { data: Analysis }) {
  const [onlyGaps, setOnlyGaps] = useState(true);
  const domains = data.competitor_domains;
  const topics = data.topics.filter((t) => !onlyGaps || t.gap);
  const maxCell = Math.max(1, ...data.topics.flatMap((t) => Object.values(t.competitor_pages)), ...data.topics.map((t) => t.our_pages));
  const locGaps = data.locations.filter((l) => l.gap);
  const ours = data.benchmarks[data.our_domain];

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="Topic coverage matrix"
          description="Topics competitors emphasise (titles, headings, copy), counted per site. Darker = more pages."
          action={
            <label className="flex items-center gap-2 text-xs text-ink-2">
              <input type="checkbox" checked={onlyGaps} onChange={(e) => setOnlyGaps(e.target.checked)} className="accent-[var(--brand)]" />
              Only topics we don&apos;t cover
            </label>
          }
        />
        <Table>
          <thead>
            <tr>
              <Th>Topic</Th>
              <Th className="text-center">{data.our_domain} (you)</Th>
              {domains.map((d) => (
                <Th key={d} className="text-center">
                  {d}
                </Th>
              ))}
              <Th>Example page</Th>
            </tr>
          </thead>
          <tbody>
            {topics.slice(0, 40).map((t) => (
              <tr key={t.topic}>
                <Td className="font-medium">
                  {t.topic} {t.gap && <Badge tone="brand" className="ml-1">gap</Badge>}
                </Td>
                <Td className="text-center">
                  <Heat n={t.our_pages} max={maxCell} />
                </Td>
                {domains.map((d) => (
                  <Td key={d} className="text-center">
                    <Heat n={t.competitor_pages[d] ?? 0} max={maxCell} />
                  </Td>
                ))}
                <Td className="max-w-64 truncate text-xs">
                  {t.example_urls[0] && (
                    <a href={t.example_urls[0]} target="_blank" rel="noreferrer" className="text-brand underline-offset-2 hover:underline">
                      {t.example_urls[0].replace(/^https?:\/\/(www\.)?/, "")}
                    </a>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Location gaps" description="Ontario places competitors target where we have no dedicated page" />
          {locGaps.length ? (
            <Table>
              <thead>
                <tr>
                  <Th>Place</Th>
                  <Th className="text-right">Competitor location pages</Th>
                  <Th className="text-right">Competitors mentioning</Th>
                  <Th className="text-right">Our mentions</Th>
                </tr>
              </thead>
              <tbody className="tnum">
                {locGaps.slice(0, 20).map((l) => (
                  <tr key={l.place}>
                    <Td className="font-medium">{l.place}</Td>
                    <Td className="text-right">{l.competitor_dedicated}</Td>
                    <Td className="text-right">{l.competitor_domains}</Td>
                    <Td className="text-right">{l.our_mentions}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <CardBody className="text-sm text-ink-2">No location gaps found in the crawled pages.</CardBody>
          )}
        </Card>

        <Card>
          <CardHeader title="Page types" description="How each site structures its content" />
          <Table>
            <thead>
              <tr>
                <Th>Page type</Th>
                <Th className="text-center">You</Th>
                {domains.map((d) => (
                  <Th key={d} className="text-center">
                    {d.split(".")[0]}
                  </Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.page_types.map((p) => (
                <tr key={p.page_type}>
                  <Td className="font-medium capitalize">{p.page_type}</Td>
                  <Td className="text-center">
                    <Heat n={p.ours} max={Math.max(p.competitor_max, p.ours)} />
                  </Td>
                  {domains.map((d) => (
                    <Td key={d} className="text-center">
                      <Heat n={p.competitors[d] ?? 0} max={Math.max(p.competitor_max, p.ours)} />
                    </Td>
                  ))}
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      </div>

      <Card>
        <CardHeader title="Technical & content benchmarks" description="From the crawl. Thin page = under 300 words." />
        <Table>
          <thead>
            <tr>
              <Th>Domain</Th>
              <Th className="text-right">Pages</Th>
              <Th className="text-right">Avg words</Th>
              <Th className="text-right">Thin pages</Th>
              <Th className="text-right">With FAQ</Th>
              <Th className="text-right">With schema</Th>
              <Th className="text-right">No meta desc.</Th>
              <Th className="text-right">No H1</Th>
              <Th className="text-right">Images w/o alt</Th>
            </tr>
          </thead>
          <tbody className="tnum">
            {[data.our_domain, ...domains].map((d) => {
              const s = data.benchmarks[d];
              if (!s) return null;
              return (
                <tr key={d}>
                  <Td className={d === data.our_domain ? "font-medium" : ""}>
                    {d}
                    {d === data.our_domain && <span className="ml-1 text-xs text-ink-2">(you)</span>}
                  </Td>
                  <Td className="text-right">{s.pages}</Td>
                  <Td className="text-right">{s.avg_word_count.toLocaleString()}</Td>
                  <Td className="text-right">{s.thin_pages}</Td>
                  <Td className="text-right">{s.pages_with_faq}</Td>
                  <Td className="text-right">{s.pages_with_schema}</Td>
                  <Td className="text-right">{s.missing_meta_description}</Td>
                  <Td className="text-right">{s.missing_h1}</Td>
                  <Td className="text-right">{s.images_missing_alt_pct}%</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
        {ours && (
          <CardBody className="pt-3 text-xs text-ink-2">
            Schema types on your site: {Object.keys(ours.schema_types).join(", ") || "none detected"}
          </CardBody>
        )}
      </Card>
    </div>
  );
}
