"use client";

import { BarChart3, Bot, Database, Globe, LineChart, Mail, Search, Send } from "lucide-react";
import type { Health } from "@/lib/api";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { PageHeader } from "@/components/header";
import { Badge, Card, ErrorNote, IconTile, type IconTone, Spinner, Status } from "@/components/ui";

type State = "connected" | "missing" | "planned";

interface Integration {
  name: string;
  icon: React.ElementType;
  tone: IconTone;
  purpose: string;
  state: (h: Health) => State;
  detail: (h: Health) => string;
  phase?: string;
}

const INTEGRATIONS: Integration[] = [
  {
    name: "Anthropic Claude API",
    icon: Bot,
    tone: "green",
    purpose: "Keyword discovery, content strategy, AEO checks and live web-search SERPs.",
    state: (h) => (h.ai_enabled ? "connected" : "missing"),
    detail: (h) => (h.ai_enabled ? `Model ${h.model}` : "Add ANTHROPIC_API_KEY to .env, then restart the API."),
  },
  {
    name: "DataForSEO",
    icon: Search,
    tone: "blue",
    purpose: "Google organic rankings, monthly search volumes and keyword difficulty.",
    state: (h) => (h.keyword_metrics ? "connected" : "missing"),
    detail: (h) =>
      h.keyword_metrics ? "Google SERPs + volumes active" : "Optional. Set DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD; until then SERPs come from Claude web search.",
  },
  {
    name: "Website crawler",
    icon: Globe,
    tone: "teal",
    purpose: "Collects your pages and competitors' pages for gap analysis and change tracking.",
    state: () => "connected",
    detail: (h) =>
      h.crawler ? `${h.crawler.user_agent} · robots.txt respected · ${h.crawler.concurrency} parallel, ${h.crawler.delay_seconds}s delay` : "Ready",
  },
  {
    name: "Database",
    icon: Database,
    tone: "purple",
    purpose: "Stores every run, crawl snapshot, SERP, score and recommendation for history and trends.",
    state: () => "connected",
    detail: (h) => (h.database === "postgresql" ? "PostgreSQL" : "SQLite (prototype). PostgreSQL + pgvector in production via DATABASE_URL."),
  },
  {
    name: "Google Search Console",
    icon: LineChart,
    tone: "amber",
    purpose: "Real impressions, clicks and positions for your own pages, so recommendations learn from results.",
    state: () => "planned",
    detail: () => "OAuth connection to the site's GSC property.",
    phase: "Phase 2",
  },
  {
    name: "Google Analytics 4",
    icon: BarChart3,
    tone: "rose",
    purpose: "Organic traffic and lead conversions per page, to report growth in business terms.",
    state: () => "planned",
    detail: () => "GA4 Data API, read-only.",
    phase: "Phase 2",
  },
  {
    name: "Automated email reports",
    icon: Mail,
    tone: "violet",
    purpose: "Weekly summary: new competitor pages, ranking changes, the next pages to build.",
    state: () => "planned",
    detail: () => "Scheduled runs (Celery beat) + transactional email.",
    phase: "Later",
  },
  {
    name: "CMS publishing",
    icon: Send,
    tone: "blue",
    purpose: "Push approved page drafts to WordPress or Shopify as drafts for review.",
    state: () => "planned",
    detail: () => "Draft-only; a person always approves before publishing.",
    phase: "Optional",
  },
];

export default function IntegrationsPage() {
  const health = useApi(() => api.health(), []);
  const h = health.data;
  return (
    <>
      <PageHeader title="Integrations" description="Data sources the platform reads from, what each one is used for, and what is planned next." />
      {health.error ? (
        <ErrorNote error={health.error} />
      ) : !h ? (
        <Spinner />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {INTEGRATIONS.map((i) => {
            const state = i.state(h);
            return (
              <Card key={i.name} className="flex items-start gap-4 p-5">
                <IconTile icon={i.icon} tone={i.tone} size="lg" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-base font-bold">{i.name}</div>
                    {state === "connected" ? (
                      <Status kind="good" label="Connected" />
                    ) : state === "missing" ? (
                      <Status kind="warning" label="Not configured" />
                    ) : (
                      <Badge>{i.phase ?? "Planned"}</Badge>
                    )}
                  </div>
                  <p className="mt-1 text-sm leading-6 text-ink-2">{i.purpose}</p>
                  <p className="mt-2 text-xs text-ink-3">{i.detail(h)}</p>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
