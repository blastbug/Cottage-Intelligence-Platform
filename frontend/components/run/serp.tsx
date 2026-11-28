"use client";

import { useState } from "react";
import type { SerpPayload } from "@/lib/api";
import { Badge, Card, CardBody, CardHeader, cn, EmptyState } from "@/components/ui";
import { DomainBarChart } from "@/components/charts";

const KIND_LABEL: Record<string, string> = {
  site: "",
  directory: "Directory",
  marketplace: "Marketplace",
  forum: "Forum",
  social: "Social",
  media: "Media",
};

export function SerpTab({ data }: { data: SerpPayload }) {
  const [selected, setSelected] = useState(data.keywords[0]?.keyword_id ?? null);
  if (!data.keywords.length)
    return (
      <EmptyState title="No SERPs collected in this run">
        Live search results need a search provider: an Anthropic API key (Claude web search) or DataForSEO credentials.
      </EmptyState>
    );
  const kw = data.keywords.find((k) => k.keyword_id === selected) ?? data.keywords[0];
  const provider = kw.provider === "dataforseo" ? "Google organic via DataForSEO" : "Live web search via Claude";

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="Share of voice"
          description={`Top-10 appearances across ${data.keywords.length} collected SERPs. Your domain in green.`}
        />
        <CardBody>
          <DomainBarChart
            data={data.share_of_voice.slice(0, 12).map((s) => ({ domain: s.domain, value: s.appearances, is_ours: s.is_ours }))}
            valueLabel="Top-10 appearances"
          />
        </CardBody>
      </Card>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader title="Queries checked" description={provider} />
          <ul className="max-h-[560px] overflow-y-auto pb-2">
            {data.keywords.map((k) => (
              <li key={k.keyword_id}>
                <button
                  onClick={() => setSelected(k.keyword_id)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 px-5 py-2 text-left text-sm hover:bg-surface-2",
                    k.keyword_id === kw.keyword_id && "bg-brand-soft font-medium",
                  )}
                >
                  <span className="min-w-0 truncate">{k.keyword}</span>
                  <span className="tnum shrink-0 text-xs text-ink-2">{k.our_position ? `#${k.our_position}` : "—"}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader
            title={`“${kw.keyword}”`}
            description={`${kw.location ?? ""} · ${kw.our_position ? `you rank #${kw.our_position}` : "you are not in these results"}`}
          />
          <ol className="divide-y divide-border border-t border-border">
            {kw.results.map((r) => (
              <li key={r.position} className={cn("flex gap-3 px-5 py-3", r.is_ours && "bg-brand-soft")}>
                <span className="tnum w-6 shrink-0 text-sm font-semibold text-ink-2">{r.position}</span>
                <div className="min-w-0">
                  <a href={r.url} target="_blank" rel="noreferrer" className="block truncate text-sm font-medium text-ink hover:underline">
                    {r.title || r.url}
                  </a>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-2">
                    <span className="truncate">{r.domain}</span>
                    {r.is_ours && <Badge tone="brand">You</Badge>}
                    {r.is_tracked_competitor && <Badge>Tracked competitor</Badge>}
                    {KIND_LABEL[r.kind] && <Badge>{KIND_LABEL[r.kind]}</Badge>}
                    {r.page_age && <span className="text-ink-3">{r.page_age}</span>}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}
