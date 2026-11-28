"use client";

import { Check, Loader2 } from "lucide-react";
import { useEffect, useRef } from "react";
import type { Run } from "@/lib/api";
import { STAGES } from "@/lib/api";
import { Card, CardBody, CardHeader, cn, Progress } from "@/components/ui";

export function RunProgress({ run }: { run: Run }) {
  const currentIdx = STAGES.findIndex((s) => s.id === run.stage);
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [run.log?.length]);

  return (
    <Card>
      <CardHeader
        title={run.status === "failed" ? "Run failed" : "Analysis in progress"}
        description={run.status === "failed" ? run.error : `${Math.round(run.progress * 100)}% complete · results appear as soon as the run finishes`}
      />
      <CardBody>
        <Progress value={run.progress} />
        <ol className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {STAGES.map((s, i) => {
            const done = run.status === "completed" || i < currentIdx;
            const active = i === currentIdx && run.status === "running";
            return (
              <li
                key={s.id}
                className={cn(
                  "rounded-lg border px-3 py-2.5",
                  active ? "border-brand bg-brand-soft" : "border-border",
                )}
              >
                <div className="flex items-center gap-1.5 text-sm font-medium text-ink">
                  {done ? (
                    <Check className="size-4" style={{ color: "var(--good)" }} aria-label="done" />
                  ) : active ? (
                    <Loader2 className="size-4 animate-spin text-brand" aria-label="running" />
                  ) : (
                    <span className="tnum text-xs text-ink-3">{i + 1}</span>
                  )}
                  {s.label}
                </div>
                <div className="mt-0.5 text-xs text-ink-2">{s.detail}</div>
              </li>
            );
          })}
        </ol>
        <RunLog run={run} innerRef={logRef} />
      </CardBody>
    </Card>
  );
}

export function RunLog({ run, innerRef, height = "h-72" }: { run: Run; innerRef?: React.Ref<HTMLDivElement>; height?: string }) {
  return (
    <div ref={innerRef} className={cn("mt-5 overflow-y-auto rounded-lg border border-border bg-surface-2 p-3 font-mono text-[12px] leading-5", height)}>
      {(run.log ?? []).map((l, i) => (
        <div key={i} className="flex gap-3">
          <span className="tnum shrink-0 text-ink-3">{new Date(l.ts).toLocaleTimeString()}</span>
          <span className="w-20 shrink-0 text-ink-2">{l.stage}</span>
          <span className={cn(l.level === "error" && "text-critical", l.level === "warning" && "text-ink", "min-w-0 break-words")}>
            {l.level === "warning" && "⚠ "}
            {l.message}
          </span>
        </div>
      ))}
    </div>
  );
}
