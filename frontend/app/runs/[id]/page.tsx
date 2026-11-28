"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import type { Analysis, Opportunity, RecommendationsPayload, Region, SerpPayload, Snapshot } from "@/lib/api";
import { api, fmtDate } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Badge, ErrorNote, Spinner, Status, Tabs } from "@/components/ui";
import { PageHeader } from "@/components/header";
import { RunLog, RunProgress } from "@/components/run/progress";
import { RecommendationsTab } from "@/components/run/recommendations";
import { OpportunitiesTab } from "@/components/run/opportunities";
import { GapsTab } from "@/components/run/gaps";
import { SerpTab } from "@/components/run/serp";
import { CompetitorsTab } from "@/components/run/competitors";

type TabId = "recommendations" | "opportunities" | "gaps" | "serp" | "competitors" | "log";

interface Report {
  recs: RecommendationsPayload;
  opps: Opportunity[];
  analysis: Analysis;
  serp: SerpPayload;
  snapshots: Snapshot[];
  regions: Region[];
}

function RunPageInner() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const router = useRouter();
  const search = useSearchParams();
  const [tab, setTab] = useState<TabId>((search.get("tab") as TabId) || "recommendations");
  const [live, setLive] = useState(true);
  const run = useApi(() => api.run(id), [id], live ? 1500 : null);
  const [report, setReport] = useState<Report | null>(null);
  const [reportError, setReportError] = useState<unknown>(null);

  const status = run.data?.status;
  useEffect(() => {
    if (status === "completed" || status === "failed") setLive(false);
  }, [status]);

  useEffect(() => {
    if (status !== "completed" || report) return;
    Promise.all([api.recommendations(id), api.opportunities(id), api.analysis(id), api.serp(id), api.runCompetitors(id), api.regions()])
      .then(([recs, opps, analysis, serp, snapshots, regions]) => setReport({ recs, opps, analysis, serp, snapshots, regions }))
      .catch(setReportError);
  }, [status, id, report]);

  function selectTab(t: TabId) {
    setTab(t);
    router.replace(`/runs/${id}?tab=${t}`, { scroll: false });
  }

  if (run.loading && !run.data) return <Spinner />;
  if (run.error) return <ErrorNote error={run.error} />;
  const r = run.data!;

  const header = (
    <PageHeader
      eyebrow="Analysis report"
      title={`Analysis #${r.id}`}
      description={
        <span className="flex flex-wrap items-center gap-2">
          <span>{r.region_name}</span>·<span>{fmtDate(r.created_at)}</span>·
          {r.competitors.map((c) => (
            <Badge key={c}>{c.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</Badge>
          ))}
        </span>
      }
      action={
        r.status === "completed" ? (
          <div className="text-right text-xs text-ink-2">
            <Status kind="good" label="Completed" />
            {r.usage && (r.usage.input_tokens > 0 || r.usage.output_tokens > 0) && (
              <div className="tnum mt-1">
                AI usage: {r.usage.input_tokens.toLocaleString()} in / {r.usage.output_tokens.toLocaleString()} out tokens
              </div>
            )}
          </div>
        ) : null
      }
    />
  );

  if (r.status !== "completed") {
    return (
      <>
        {header}
        <RunProgress run={r} />
      </>
    );
  }

  if (reportError) return (<>{header}<ErrorNote error={reportError} /></>);
  if (!report) return (<>{header}<Spinner label="Loading report" /></>);

  const tabs: { id: TabId; label: string; count?: number }[] = [
    { id: "recommendations", label: "Recommendations", count: report.recs.recommendations.length },
    { id: "opportunities", label: "Opportunities", count: report.opps.length },
    { id: "gaps", label: "Content gaps", count: report.analysis.topics.filter((t) => t.gap).length },
    { id: "serp", label: "SERP data", count: report.serp.keywords.length },
    { id: "competitors", label: "Crawl & changes", count: report.snapshots.length },
    { id: "log", label: "Pipeline log" },
  ];

  return (
    <>
      {header}
      <Tabs tabs={tabs} value={tab} onChange={selectTab} />
      <div className="mt-5">
        {tab === "recommendations" && <RecommendationsTab data={report.recs} />}
        {tab === "opportunities" && <OpportunitiesTab data={report.opps} regions={report.regions} />}
        {tab === "gaps" && <GapsTab data={report.analysis} />}
        {tab === "serp" && <SerpTab data={report.serp} />}
        {tab === "competitors" && <CompetitorsTab data={report.snapshots} />}
        {tab === "log" && <RunLog run={r} height="h-[600px]" />}
      </div>
    </>
  );
}

export default function RunPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <RunPageInner />
    </Suspense>
  );
}
