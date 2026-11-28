"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Search, Sparkles } from "lucide-react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { PageHeader } from "@/components/header";
import { LatestRun, RunSource } from "@/components/latest-run";
import { AeoView } from "@/components/aeo-view";
import { SerpTab } from "@/components/run/serp";
import type { Run } from "@/lib/api";
import { ErrorNote, Spinner, Tabs } from "@/components/ui";

type Tab = "seo" | "aeo";

function SeoBody({ run }: { run: Run }) {
  const serp = useApi(() => api.serp(run.id), [run.id]);
  if (serp.loading && !serp.data) return <Spinner />;
  if (serp.error) return <ErrorNote error={serp.error} />;
  return (
    <>
      <p className="mb-4 text-xs text-ink-2">
        <RunSource run={run} tab="serp" />
      </p>
      <SerpTab data={serp.data!} />
    </>
  );
}

function PerformanceInner() {
  const search = useSearchParams();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>(search.get("tab") === "aeo" ? "aeo" : "seo");
  const select = (t: Tab) => {
    setTab(t);
    router.replace(`/performance?tab=${t}`, { scroll: false });
  };
  return (
    <>
      <PageHeader
        title="SEO & AEO Performance"
        description="Who ranks for your buyers' searches, and who AI assistants recommend when buyers ask."
      />
      <Tabs
        className="mb-5"
        value={tab}
        onChange={select}
        tabs={[
          { id: "seo", label: "Search (SEO)", icon: Search },
          { id: "aeo", label: "AI Search (AEO)", icon: Sparkles },
        ]}
      />
      {tab === "seo" ? <LatestRun>{(run) => <SeoBody run={run} />}</LatestRun> : <AeoView />}
    </>
  );
}

export default function PerformancePage() {
  return (
    <Suspense fallback={<Spinner />}>
      <PerformanceInner />
    </Suspense>
  );
}
