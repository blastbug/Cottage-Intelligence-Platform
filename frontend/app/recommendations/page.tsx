"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import type { Run } from "@/lib/api";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { PageHeader } from "@/components/header";
import { LatestRun, RunSource } from "@/components/latest-run";
import { RecommendationsTab } from "@/components/run/recommendations";
import { ErrorNote, Spinner } from "@/components/ui";

function Body({ run }: { run: Run }) {
  const search = useSearchParams();
  const rank = Number(search.get("rank") ?? 0) || undefined;
  const d = useApi(() => api.recommendations(run.id), [run.id]);
  if (d.loading && !d.data) return <Spinner />;
  if (d.error) return <ErrorNote error={d.error} />;
  return (
    <>
      <p className="mb-4 text-xs text-ink-2">
        <RunSource run={run} tab="recommendations" />
      </p>
      <RecommendationsTab data={d.data!} initialRank={rank} />
    </>
  );
}

export default function RecommendationsPage() {
  return (
    <>
      <PageHeader
        title="Page Recommendations"
        description="The pages to build or improve next, ranked by opportunity, with the evidence, outline and AEO notes for each."
      />
      <Suspense fallback={<Spinner />}>
        <LatestRun>{(run) => <Body run={run} />}</LatestRun>
      </Suspense>
    </>
  );
}
