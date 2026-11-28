"use client";

import Link from "next/link";
import { ArrowRight, FileText } from "lucide-react";
import type { Run } from "@/lib/api";
import { api, fmtDate } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Button, EmptyState, ErrorNote, Spinner } from "./ui";

/** Renders children with the latest completed analysis run, or a helpful empty state. */
export function LatestRun({ children }: { children: (run: Run) => React.ReactNode }) {
  const runs = useApi(() => api.runs(), []);
  if (runs.loading && !runs.data) return <Spinner />;
  if (runs.error) return <ErrorNote error={runs.error} />;
  const run = runs.data?.find((r) => r.status === "completed");
  if (!run) {
    return (
      <EmptyState
        icon={FileText}
        title="No completed analysis yet"
        action={
          <Link href="/analyze">
            <Button>
              Run an analysis <ArrowRight className="size-4" />
            </Button>
          </Link>
        }
      >
        This view is built from an analysis run: crawl, gap analysis, keyword discovery and scoring.
      </EmptyState>
    );
  }
  return <>{children(run)}</>;
}

export function RunSource({ run, tab }: { run: Run; tab?: string }) {
  return (
    <span>
      From analysis #{run.id} · {run.region_name} · {fmtDate(run.finished_at)} ·{" "}
      <Link href={`/runs/${run.id}${tab ? `?tab=${tab}` : ""}`} className="font-semibold text-brand hover:underline">
        full report
      </Link>
    </span>
  );
}

/** Fetch several endpoints for a run; returns null while loading. */
export function useRunData<T>(runId: number, fn: (id: number) => Promise<T>) {
  return useApi(() => fn(runId), [runId]);
}
