"use client";

import Link from "next/link";
import { ArrowRight, Bot, Brain, Cpu, Gauge, Globe, Layers, Radar, Sparkles } from "lucide-react";
import type { Health, Run } from "@/lib/api";
import { api, fmtDate } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { PageHeader } from "@/components/header";
import { Badge, Button, Card, CardBody, CardHeader, IconTile, type IconTone, Spinner, Status } from "@/components/ui";

interface Workflow {
  stage: string;
  name: string;
  icon: React.ElementType;
  tone: IconTone;
  job: string;
  input: string;
  output: string;
  engine: (h: Health | null) => { label: string; ai: boolean };
}

const WORKFLOWS: Workflow[] = [
  {
    stage: "collect",
    name: "Site Collector",
    icon: Globe,
    tone: "teal",
    job: "Crawls your site and each competitor: sitemap first, robots.txt respected, throttled. Extracts titles, headings, copy, schema.org types, FAQ blocks, places and links.",
    input: "Competitor URLs",
    output: "Page snapshots + change diffs",
    engine: () => ({ label: "Deterministic crawler (httpx)", ai: false }),
  },
  {
    stage: "analyze",
    name: "Content Analyst",
    icon: Layers,
    tone: "green",
    job: "Builds the topic × domain coverage matrix, finds location gaps and page-type gaps, and benchmarks content depth and technical SEO.",
    input: "Page snapshots",
    output: "Topic, location and page-type gaps",
    engine: () => ({ label: "Text mining (n-grams, coverage)", ai: false }),
  },
  {
    stage: "discover",
    name: "Keyword Scout",
    icon: Radar,
    tone: "blue",
    job: "Turns the gaps into the queries Ontario buyers actually type, labels intent and relative demand, then checks the top candidates in live search results.",
    input: "Gaps + seed topics",
    output: "Keywords with live SERPs",
    engine: (h) =>
      h?.ai_enabled
        ? { label: `Claude (${h.model}) structured output + ${h.serp_provider === "dataforseo" ? "DataForSEO" : "web search"}`, ai: true }
        : { label: "Rule-based fallback (no AI key)", ai: false },
  },
  {
    stage: "score",
    name: "Opportunity Scorer",
    icon: Gauge,
    tone: "amber",
    job: "Scores every keyword 0–100: demand, content gap, buyer intent, weak competition and regional fit. Every component is shown, nothing is a black box.",
    input: "Keywords + SERPs + crawl",
    output: "Ranked opportunities",
    engine: () => ({ label: "Transparent weighted model", ai: false }),
  },
  {
    stage: "recommend",
    name: "Content Strategist",
    icon: Brain,
    tone: "purple",
    job: "Writes the page plan: which pages to build or improve, target and secondary keywords, H2 outline, competitors to beat and how to make each page quotable by AI.",
    input: "Top opportunities + evidence",
    output: "Ranked page plan + insights",
    engine: (h) => (h?.ai_enabled ? { label: `Claude (${h.model}), high effort, schema-validated`, ai: true } : { label: "Rule-based fallback (no AI key)", ai: false }),
  },
  {
    stage: "aeo",
    name: "AEO Monitor",
    icon: Sparkles,
    tone: "violet",
    job: "Asks an AI assistant (with live web search) the questions buyers ask, and records whether you or your competitors are mentioned or cited.",
    input: "Buyer questions",
    output: "Mention & citation checks",
    engine: (h) => (h?.ai_enabled ? { label: `Claude (${h.model}) + web search`, ai: true } : { label: "Needs an Anthropic API key", ai: false }),
  },
];

function StageStatus({ run, stage }: { run: Run | null; stage: string }) {
  if (!run) return <Status kind="neutral" label="Not run yet" />;
  const entries = (run.log ?? []).filter((l) => l.stage === stage);
  const last = entries[entries.length - 1];
  const errors = entries.filter((l) => l.level === "error").length;
  const warnings = entries.filter((l) => l.level === "warning").length;
  return (
    <div className="space-y-1.5">
      {run.status === "running" && run.stage === stage ? (
        <Status kind="running" label="Running now" />
      ) : errors ? (
        <Status kind="critical" label={`${errors} error${errors > 1 ? "s" : ""} in run #${run.id}`} />
      ) : !entries.length && (run.status === "running" || run.status === "queued") ? (
        <Status kind="neutral" label={`Queued in run #${run.id}`} />
      ) : entries.length ? (
        <Status kind={warnings ? "warning" : "good"} label={warnings ? `Completed with ${warnings} warning${warnings > 1 ? "s" : ""} · #${run.id}` : `Completed · run #${run.id}`} />
      ) : (
        <Status kind="neutral" label={`Skipped in run #${run.id}`} />
      )}
      {last && <p className="line-clamp-2 text-xs text-ink-2">{last.message}</p>}
    </div>
  );
}

export default function AgentsPage() {
  const health = useApi(() => api.health(), []);
  const runs = useApi(() => api.runs(), []);
  const latestId = runs.data?.find((r) => r.status === "completed" || r.status === "running")?.id ?? null;
  const run = useApi(() => (latestId ? api.run(latestId) : Promise.resolve(null)), [latestId]);
  const r = run.data;

  return (
    <>
      <PageHeader
        title="AI Agents"
        description="Six specialised workflows sharing one model, each with a single job, a validated output schema and a rule-based fallback."
      />

      <Card variant="highlight" className="mb-5 flex flex-wrap items-center gap-4 p-5">
        <IconTile icon={Bot} tone="green" size="lg" />
        <div className="min-w-0 flex-1">
          <div className="text-base font-bold">Workflows, not a swarm of autonomous agents</div>
          <p className="mt-1 max-w-4xl text-sm leading-6 text-ink-2">
            The business outcome (which pages to build, and why) comes from a fixed pipeline where AI is used only where judgement is needed. That
            keeps the cost per run predictable (well under US$1), makes every number auditable, and lets each step be tested on its own.
          </p>
        </div>
        {r?.usage && (r.usage.input_tokens > 0 || r.usage.output_tokens > 0) && (
          <div className="tnum text-right text-xs text-ink-2">
            <div className="text-sm font-bold text-ink">
              {(r.usage.input_tokens + r.usage.output_tokens).toLocaleString()} tokens
            </div>
            used by run #{r.id}
          </div>
        )}
      </Card>

      {health.loading && !health.data ? (
        <Spinner />
      ) : (
        <div className="grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
          {WORKFLOWS.map((w, i) => {
            const eng = w.engine(health.data);
            return (
              <Card key={w.stage} className="flex flex-col">
                <CardHeader
                  icon={w.icon}
                  tone={w.tone}
                  title={w.name}
                  description={`Step ${i + 1} of 6`}
                  action={<Badge tone={eng.ai ? "brand" : "neutral"}>{eng.ai ? "AI" : "Code"}</Badge>}
                />
                <CardBody className="flex flex-1 flex-col">
                  <p className="text-sm leading-6 text-ink">{w.job}</p>
                  <div className="mt-4 flex items-center gap-2 text-xs">
                    <span className="rounded-lg border border-border bg-white/[0.03] px-2 py-1 text-ink-2">{w.input}</span>
                    <ArrowRight className="size-3.5 text-ink-3" aria-hidden />
                    <span className="rounded-lg border border-[rgba(47,210,122,0.3)] bg-[rgba(47,210,122,0.08)] px-2 py-1 text-good-ink">{w.output}</span>
                  </div>
                  <div className="mt-3 flex items-center gap-1.5 text-xs text-ink-2">
                    <Cpu className="size-3.5" aria-hidden /> {eng.label}
                  </div>
                  <div className="mt-auto border-t border-border pt-3">
                    <div className="mt-1">
                      <StageStatus run={r ?? null} stage={w.stage} />
                    </div>
                  </div>
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-2">
        <span>{r ? `Status from analysis #${r.id} · ${fmtDate(r.finished_at ?? r.created_at)}` : "No runs yet."}</span>
        <Link href="/analyze">
          <Button size="sm">
            Start a run <ArrowRight className="size-3.5" />
          </Button>
        </Link>
      </div>
    </>
  );
}
