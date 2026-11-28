"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Gauge, Globe, ListChecks, MapPin, Search, Sparkles, Users } from "lucide-react";
import { PageHeader } from "@/components/header";
import { api, STAGES } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Button, Card, CardBody, CardHeader, ErrorNote, Input, Label, Select, Spinner, Textarea } from "@/components/ui";

export default function AnalyzePage() {
  return (
    <Suspense fallback={<Spinner />}>
      <AnalyzeInner />
    </Suspense>
  );
}

function AnalyzeInner() {
  const router = useRouter();
  const search = useSearchParams();
  const project = useApi(() => api.project(), []);
  const regions = useApi(() => api.regions(), []);
  const health = useApi(() => api.health(), []);

  const [competitors, setCompetitors] = useState("");
  const [region, setRegion] = useState(search.get("region") ?? "ontario");
  const [seeds, setSeeds] = useState("prefab cottages\nbunkies\nmodular cottage cost");
  const [maxPages, setMaxPages] = useState(40);
  const [serpKeywords, setSerpKeywords] = useState(12);
  const [includeAeo, setIncludeAeo] = useState(true);
  const [aeoQuestions, setAeoQuestions] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (project.data && !competitors) {
      setCompetitors(project.data.competitors.map((c) => c.start_url).join("\n"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.data]);

  const lines = (s: string) =>
    s
      .split(/\n|,/)
      .map((x) => x.trim())
      .filter(Boolean);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const run = await api.createRun({
        competitors: lines(competitors),
        region,
        max_pages: maxPages,
        serp_keywords: serpKeywords,
        seed_topics: lines(seeds),
        include_aeo: includeAeo,
        aeo_questions: aeoQuestions.split("\n").map((q) => q.trim()).filter(Boolean),
      });
      router.push(`/runs/${run.id}`);
    } catch (err) {
      setError(err);
      setSubmitting(false);
    }
  }

  if (project.loading || regions.loading) return <Spinner />;
  const competitorCount = lines(competitors).length;
  const ai = health.data?.ai_enabled;
  const serpProvider = health.data?.serp_provider;
  const estQueries = (serpKeywords > 0 && serpProvider !== "none" ? serpKeywords : 0) + (includeAeo && ai ? 5 : 0);

  return (
    <>
      <PageHeader
        title="Data Pipeline"
        description="Enter competitor URLs → collect data → analyze content → discover opportunities → generate recommendations. One run, end to end."
      />

      <form onSubmit={submit} className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card>
            <CardHeader icon={Users} tone="teal" title="Competitors" description={`Compared against ${project.data?.our_domain}. Up to 8 sites, one per line.`} />
            <CardBody>
              <Label htmlFor="competitors" hint="Homepage or any section URL, e.g. a competitor's models page">
                Competitor websites
              </Label>
              <Textarea
                id="competitors"
                rows={5}
                value={competitors}
                onChange={(e) => setCompetitors(e.target.value)}
                placeholder={"https://competitor-one.ca\nhttps://competitor-two.com/cottages"}
                className="font-mono text-[13px]"
                required
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader icon={MapPin} tone="green" title="Market focus" description="Localises search results and steers keyword discovery." />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="region">Region</Label>
                <Select id="region" value={region} onChange={(e) => setRegion(e.target.value)} className="w-full">
                  {regions.data?.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
                <p className="mt-1.5 text-xs text-ink-2">
                  Search results are collected as seen from {regions.data?.find((r) => r.id === region)?.serp_city}, ON.
                </p>
              </div>
              <div>
                <Label htmlFor="seeds" hint="Products or themes you want to win">
                  Seed topics
                </Label>
                <Textarea id="seeds" rows={3} value={seeds} onChange={(e) => setSeeds(e.target.value)} />
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader icon={Gauge} tone="purple" title="Depth & AI answer visibility" />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="maxPages" hint="Per site. More pages = deeper gap analysis, longer run.">
                  Pages to crawl per site
                </Label>
                <Input id="maxPages" type="number" min={5} max={200} value={maxPages} onChange={(e) => setMaxPages(Number(e.target.value))} />
              </div>
              <div>
                <Label htmlFor="serp" hint="Top candidates get live SERP checks.">
                  Keywords to check in search
                </Label>
                <Input id="serp" type="number" min={0} max={40} value={serpKeywords} onChange={(e) => setSerpKeywords(Number(e.target.value))} />
              </div>
              <div className="sm:col-span-2">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={includeAeo} onChange={(e) => setIncludeAeo(e.target.checked)} className="size-4 accent-[var(--brand)]" />
                  Check AEO visibility: are we mentioned when buyers ask AI assistants?
                </label>
                {includeAeo && (
                  <Textarea
                    rows={3}
                    className="mt-3"
                    value={aeoQuestions}
                    onChange={(e) => setAeoQuestions(e.target.value)}
                    placeholder="Optional: your own buyer questions, one per line. Leave empty to use 5 standard questions for the region."
                  />
                )}
              </div>
            </CardBody>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader icon={ListChecks} tone="amber" title="What will run" />
            <CardBody>
              <ol className="space-y-3">
                {STAGES.map((s, i) => (
                  <li key={s.id} className="flex items-start gap-3">
                    <span className="tnum mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg border border-[rgba(47,210,122,0.35)] bg-[rgba(47,210,122,0.14)] text-xs font-extrabold text-[#8ef0b8]">
                      {i + 1}
                    </span>
                    <div className="text-sm">
                      <div className="font-semibold text-ink">{s.label}</div>
                      <div className="text-xs text-ink-2">{stageDetail(s.id, { competitorCount, maxPages, serpKeywords, ai, serpProvider, includeAeo })}</div>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="mt-5 space-y-1.5 border-t border-border pt-4 text-xs text-ink-2">
                <div className="flex items-center gap-2"><Globe className="size-3.5" /> {(competitorCount + 1) * maxPages} pages max</div>
                <div className="flex items-center gap-2"><Search className="size-3.5" /> {estQueries} live web searches</div>
                <div className="flex items-center gap-2"><MapPin className="size-3.5" /> {regions.data?.find((r) => r.id === region)?.name}</div>
                <div className="flex items-center gap-2"><Sparkles className="size-3.5" /> {ai ? "AI reasoning on" : "AI not configured: rule-based fallback"}</div>
              </div>
              <ErrorNote error={error} />
              <Button type="submit" className="mt-4 w-full" loading={submitting} disabled={!competitorCount}>
                Run analysis <ArrowRight className="size-4" />
              </Button>
              <p className="mt-2 text-center text-xs text-ink-3">Typically 3–8 minutes for 3 competitors.</p>
            </CardBody>
          </Card>
        </div>
      </form>
    </>
  );
}

function stageDetail(
  id: string,
  o: { competitorCount: number; maxPages: number; serpKeywords: number; ai?: boolean; serpProvider?: string; includeAeo: boolean },
): string {
  switch (id) {
    case "collect":
      return `Crawl your site + ${o.competitorCount || "your"} competitor${o.competitorCount === 1 ? "" : "s"} (robots.txt respected, sitemap first)`;
    case "analyze":
      return "Topic coverage matrix, location gaps, page types, technical benchmarks";
    case "discover":
      return o.ai
        ? `Claude expands gaps into buyer queries; live SERPs for top ${o.serpKeywords}`
        : "Rule-based keyword candidates from competitor topics";
    case "score":
      return "Demand × gap × intent × competition × regional fit";
    case "recommend":
      return o.ai ? "Claude writes the page plan with evidence" : "Rule-based page plan";
    case "aeo":
      return o.includeAeo ? (o.ai ? "Ask AI the questions buyers ask; record who gets cited" : "Needs AI credentials") : "Skipped";
    default:
      return "";
  }
}
