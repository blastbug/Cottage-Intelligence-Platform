"use client";

import { Globe, Layers, MapPin, ShieldCheck } from "lucide-react";
import type { Run } from "@/lib/api";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { PageHeader } from "@/components/header";
import { LatestRun, RunSource } from "@/components/latest-run";
import { GapsTab } from "@/components/run/gaps";
import { ErrorNote, Spinner, Stat } from "@/components/ui";

function Body({ run }: { run: Run }) {
  const d = useApi(() => api.analysis(run.id), [run.id]);
  if (d.loading && !d.data) return <Spinner />;
  if (d.error) return <ErrorNote error={d.error} />;
  const a = d.data!;
  const analyzed = a.competitor_domains.filter((c) => (a.benchmarks[c]?.pages ?? 0) > 0).length;
  return (
    <>
      <p className="mb-4 text-xs text-ink-2">
        <RunSource run={run} tab="gaps" />
      </p>
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={Layers} tone="green" label="Topic gaps" value={a.topics.filter((t) => t.gap).length} sub={`of ${a.topics.length} market topics found`} />
        <Stat icon={MapPin} tone="teal" label="Location gaps" value={a.locations.filter((l) => l.gap).length} sub="places competitors target, you don't" />
        <Stat icon={Globe} tone="blue" label="Competitors analyzed" value={analyzed} sub={`${a.competitor_domains.length - analyzed} blocked or empty`} />
        <Stat
          icon={ShieldCheck}
          tone="purple"
          label="Your pages with FAQ"
          value={a.benchmarks[a.our_domain]?.pages_with_faq ?? 0}
          sub={`of ${a.benchmarks[a.our_domain]?.pages ?? 0} crawled pages`}
        />
      </div>
      <GapsTab data={a} />
    </>
  );
}

export default function GapsPage() {
  return (
    <>
      <PageHeader
        title="Content Gap Analysis"
        description="What competitors publish that you don't: topics, locations, page types and technical depth, straight from the crawl."
      />
      <LatestRun>{(run) => <Body run={run} />}</LatestRun>
    </>
  );
}
