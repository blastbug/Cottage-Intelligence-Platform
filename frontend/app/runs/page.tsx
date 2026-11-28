"use client";

import Link from "next/link";
import { api, fmtDate } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Button, Card, EmptyState, ErrorNote, Progress, Spinner, Status, Table, Td, Th } from "@/components/ui";
import { PageHeader } from "@/components/header";

export default function RunsPage() {
  const { data, error, loading } = useApi(() => api.runs(), [], 4000);
  if (loading) return <Spinner />;
  if (error) return <ErrorNote error={error} />;

  return (
    <>
      <PageHeader
        title="Reports"
        description="Every analysis is stored as a full report. Re-running against the same competitors builds their change history."
        action={
          <Link href="/analyze">
            <Button>New analysis</Button>
          </Link>
        }
      />
      {!data?.length ? (
        <EmptyState title="No runs yet" action={<Link href="/analyze"><Button>Start one</Button></Link>} />
      ) : (
        <Card>
          <Table>
            <thead>
              <tr>
                <Th>Run</Th>
                <Th>Status</Th>
                <Th>Competitors</Th>
                <Th>Region</Th>
                <Th className="text-right">Pages</Th>
                <Th className="text-right">Opportunities</Th>
                <Th className="text-right">Top score</Th>
                <Th>Started</Th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id} className="hover:bg-white/[0.03]">
                  <Td>
                    <Link href={`/runs/${r.id}`} className="font-medium text-brand">
                      #{r.id}
                    </Link>
                  </Td>
                  <Td className="min-w-40">
                    {r.status === "running" || r.status === "queued" ? (
                      <div className="space-y-1.5">
                        <Status kind="running" label={`${r.stage} · ${Math.round(r.progress * 100)}%`} />
                        <Progress value={r.progress} />
                      </div>
                    ) : r.status === "completed" ? (
                      <Status kind="good" label="Completed" />
                    ) : (
                      <Status kind="critical" label="Failed" />
                    )}
                  </Td>
                  <Td className="text-xs text-ink-2">{r.competitors.map((c) => c.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")).join(", ")}</Td>
                  <Td className="text-ink-2">{r.region_name}</Td>
                  <Td className="tnum text-right">{r.counts?.pages_crawled ?? "—"}</Td>
                  <Td className="tnum text-right">{r.counts?.keywords ?? "—"}</Td>
                  <Td className="tnum text-right">{r.top_score?.toFixed(0) ?? "—"}</Td>
                  <Td className="text-ink-2">{fmtDate(r.created_at)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );
}
