"use client";

import { Gauge, Radar, Search, Target } from "lucide-react";
import type { Run } from "@/lib/api";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { PageHeader } from "@/components/header";
import { LatestRun, RunSource } from "@/components/latest-run";
import { OpportunitiesTab } from "@/components/run/opportunities";
import { ErrorNote, Spinner, Stat } from "@/components/ui";

function Body({ run }: { run: Run }) {
  const d = useApi(() => Promise.all([api.opportunities(run.id), api.regions()]), [run.id]);
  if (d.loading && !d.data) return <Spinner />;
  if (d.error) return <ErrorNote error={d.error} />;
  const [opps, regions] = d.data!;
  const avg = opps.length ? opps.reduce((a, o) => a + o.score, 0) / opps.length : 0;
  return (
    <>
      <p className="mb-4 text-xs text-ink-2">
        <RunSource run={run} tab="opportunities" />
      </p>
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={Search} tone="blue" label="Keywords scored" value={opps.length} sub="from competitor gaps, seeds and AI expansion" />
        <Stat icon={Target} tone="purple" label="High-value (70+)" value={opps.filter((o) => o.score >= 70).length} sub="worth a page in the next sprint" />
        <Stat icon={Gauge} tone="green" label="Average score" value={avg.toFixed(0)} sub="out of 100" />
        <Stat icon={Radar} tone="amber" label="Checked in live search" value={opps.filter((o) => o.serp_checked).length} sub="real SERP evidence behind the score" />
      </div>
      <OpportunitiesTab data={opps} regions={regions} />
    </>
  );
}

export default function KeywordsPage() {
  return (
    <>
      <PageHeader
        title="Keyword Intelligence"
        description="Buyer queries discovered from competitor gaps and live search, each scored 0–100 with every component visible."
      />
      <LatestRun>{(run) => <Body run={run} />}</LatestRun>
    </>
  );
}
