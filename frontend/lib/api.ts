// Empty = same origin: the Next.js server proxies /api/* to the backend (see next.config.ts).
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, "Cannot reach the dashboard server. Check your connection.");
  }
  if (res.status === 401 && typeof window !== "undefined") {
    // The session ended (idle for too long, or the password changed; see proxy.ts): sign in again, then come back here.
    window.location.assign(`/auth/lock?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail ?? body);
    } catch {
      // Not a FastAPI error body: the proxy could not reach the backend.
      if (res.status >= 500) detail = "The API did not respond. Is the backend running on port 8000?";
    }
    throw new ApiError(res.status, detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => request<Health>("/api/health"),
  regions: () => request<Region[]>("/api/regions"),
  project: () => request<Project>("/api/project"),
  updateProject: (body: { name: string; our_domain: string }) =>
    request<Project>("/api/project", { method: "PUT", body: JSON.stringify(body) }),
  addCompetitor: (url: string) => request<Project>("/api/competitors", { method: "POST", body: JSON.stringify({ url }) }),
  deleteCompetitor: (id: number) => request<Project>(`/api/competitors/${id}`, { method: "DELETE" }),
  createRun: (body: RunInput) => request<Run>("/api/runs", { method: "POST", body: JSON.stringify(body) }),
  runs: () => request<Run[]>("/api/runs"),
  run: (id: number) => request<Run>(`/api/runs/${id}`),
  opportunities: (id: number) => request<Opportunity[]>(`/api/runs/${id}/opportunities`),
  recommendations: (id: number) => request<RecommendationsPayload>(`/api/runs/${id}/recommendations`),
  serp: (id: number) => request<SerpPayload>(`/api/runs/${id}/serp`),
  analysis: (id: number) => request<Analysis>(`/api/runs/${id}/analysis`),
  runCompetitors: (id: number) => request<Snapshot[]>(`/api/runs/${id}/competitors`),
  history: () => request<DomainHistory[]>("/api/history"),
  aeo: () => request<AeoPayload>("/api/aeo"),
  dashboard: () => request<Dashboard>("/api/dashboard"),
  overview: (days: number) => request<Overview>(`/api/overview?days=${days}`),
};

// ------------------------------------------------------------------ types

export interface Health {
  ok: boolean;
  ai_enabled: boolean;
  model: string | null;
  serp_provider: "dataforseo" | "claude_web_search" | "none";
  keyword_metrics: string | null;
  active_run_id: number | null;
  crawler?: { user_agent: string; concurrency: number; delay_seconds: number; respects_robots: boolean };
  database?: string;
}

export interface Region {
  id: string;
  name: string;
  serp_city: string;
  places: string[];
}

export interface Competitor {
  id: number;
  domain: string;
  start_url: string;
  label: string;
}

export interface Project {
  id: number;
  name: string;
  our_domain: string;
  competitors: Competitor[];
}

export interface RunInput {
  competitors: string[];
  region: string;
  max_pages: number;
  serp_keywords: number;
  seed_topics: string[];
  include_aeo: boolean;
  aeo_questions: string[];
}

export interface LogEntry {
  ts: string;
  stage: string;
  level: "info" | "warning" | "error";
  message: string;
}

export interface RunCounts {
  pages_crawled: number;
  competitors: number;
  keywords: number;
  high_value_opportunities: number;
  recommendations: number;
  aeo_questions: number;
  aeo_visible: number;
}

export interface Run {
  id: number;
  status: "queued" | "running" | "completed" | "failed";
  stage: string;
  progress: number;
  region: string;
  region_name: string;
  competitors: string[];
  params: Partial<RunInput>;
  error: string | null;
  created_at: string;
  finished_at: string | null;
  counts: RunCounts | null;
  top_score: number | null;
  executive_summary: string | null;
  recommendations_by: "ai" | "rules" | null;
  serp_provider: string | null;
  usage: { input_tokens: number; output_tokens: number } | null;
  log?: LogEntry[];
}

export interface ScoreBreakdown {
  demand: number;
  gap: number;
  intent: number;
  competition: number;
  regional: number;
  weights: Record<string, number>;
  demand_basis: "volume" | "estimate";
}

export interface Opportunity {
  id: number;
  keyword_id: number;
  keyword: string;
  cluster: string;
  intent: string;
  region: string;
  region_name: string;
  source: string;
  score: number;
  breakdown: ScoreBreakdown;
  gap_type: "new_page" | "improve_page" | "location_gap" | "defend";
  our_best_url: string | null;
  our_position: number | null;
  competitors_covering: string[];
  evidence: string[];
  volume: number | null;
  difficulty: number | null;
  demand_estimate: number;
  demand_source: string;
  rationale: string;
  serp_checked: boolean;
}

export interface Recommendation {
  id: number;
  rank: number;
  kind: "new_page" | "improve_page";
  title: string;
  target_keyword: string;
  secondary_keywords: string[];
  slug: string;
  page_type: string;
  region: string;
  region_name: string;
  why: string;
  outline: string[];
  competitors_to_beat: string[];
  aeo_notes: string;
  priority: "high" | "medium" | "low";
  effort: "low" | "medium" | "high";
  score: number;
  generated_by: "ai" | "rules";
}

export interface Insight {
  id: number;
  kind: "competitor_weakness" | "quick_win" | "strategy" | "technical";
  title: string;
  detail: string;
  competitor: string | null;
}

export interface RecommendationsPayload {
  executive_summary: string | null;
  generated_by: "ai" | "rules" | null;
  recommendations: Recommendation[];
  insights: Insight[];
}

export interface SerpRow {
  position: number;
  url: string;
  domain: string;
  title: string;
  is_ours: boolean;
  is_tracked_competitor: boolean;
  kind: string;
  page_age: string;
}

export interface SerpKeyword {
  keyword_id: number;
  keyword: string;
  intent: string;
  region: string;
  provider: string | null;
  location: string | null;
  our_position: number | null;
  results: SerpRow[];
}

export interface ShareOfVoice {
  domain: string;
  appearances: number;
  best: number;
  kind: string;
  is_ours: boolean;
  is_tracked_competitor: boolean;
}

export interface SerpPayload {
  keywords: SerpKeyword[];
  share_of_voice: ShareOfVoice[];
}

export interface Topic {
  topic: string;
  competitor_pages: Record<string, number>;
  our_pages: number;
  competitor_domains: number;
  total_competitor_pages: number;
  weight: number;
  example_urls: string[];
  gap: boolean;
}

export interface LocationRow {
  place: string;
  region: string | null;
  competitors: Record<string, number>;
  competitor_dedicated: number;
  our_mentions: number;
  our_dedicated: number;
  competitor_domains: number;
  gap: boolean;
}

export interface PageTypeRow {
  page_type: string;
  ours: number;
  competitors: Record<string, number>;
  competitor_max: number;
}

export interface SnapshotStats {
  pages: number;
  avg_word_count: number;
  median_word_count: number;
  thin_pages: number;
  pages_with_faq: number;
  pages_with_schema: number;
  missing_meta_description: number;
  missing_h1: number;
  images_missing_alt_pct: number;
  page_types: Record<string, number>;
  schema_types: Record<string, number>;
  places: Record<string, number>;
  sitemap_urls?: number;
  blocked_by_robots?: number;
  boilerplate_fragments?: number;
  blocked_reason?: string | null;
  errors?: string[];
}

export interface Analysis {
  our_domain: string;
  competitor_domains: string[];
  topics: Topic[];
  locations: LocationRow[];
  page_types: PageTypeRow[];
  benchmarks: Record<string, SnapshotStats>;
}

export interface SnapshotDiff {
  new_count: number;
  removed_count: number;
  changed_count: number;
  new_pages: { url: string; title: string; page_type?: string }[];
  removed_pages: { url: string; title: string }[];
  changed_pages: { url: string; title: string; old_title: string | null; word_delta: number }[];
  previous_snapshot_id: number;
  previous_at: string;
}

export interface CrawledPage {
  url: string;
  title: string;
  page_type: string;
  word_count: number;
  has_faq: boolean;
  schema_types: string[];
  places: string[];
  meta_description: boolean;
  h1: string;
}

export interface Snapshot {
  snapshot_id: number;
  domain: string;
  is_ours: boolean;
  pages_count: number;
  stats: SnapshotStats;
  diff: SnapshotDiff | null;
  created_at: string;
  pages: CrawledPage[];
}

export interface DomainHistory {
  domain: string;
  is_ours: boolean;
  snapshots: {
    snapshot_id: number;
    run_id: number;
    created_at: string;
    pages: number;
    avg_word_count: number;
    pages_with_faq: number;
    location_pages: number;
    new: number | null;
    removed: number | null;
    changed: number | null;
    new_pages: { url: string; title: string }[];
    changed_pages: { url: string; title: string; word_delta: number }[];
  }[];
}

export interface AeoCheck {
  id: number;
  run_id: number | null;
  engine: string;
  question: string;
  mentioned: boolean;
  cited: boolean;
  cited_domains: string[];
  competitors_mentioned: string[];
  answer_excerpt: string;
  created_at: string;
}

export interface AeoPayload {
  default_questions: string[];
  trend: { run_id: number; date: string; questions: number; visible: number }[];
  latest_run_id: number | null;
  top_cited_domains: { domain: string; count: number }[];
  competitor_mentions: Record<string, number>;
  checks: AeoCheck[];
}

export interface Dashboard {
  project: Project;
  runs_total: number;
  latest_run: Run | null;
  score_distribution?: { bucket: string; count: number }[];
  gap_types?: { gap_type: string; count: number }[];
  top_opportunities?: {
    keyword: string;
    score: number;
    gap_type: string;
    intent: string;
    region_name: string;
    our_position: number | null;
  }[];
  top_recommendations?: {
    rank: number;
    title: string;
    target_keyword: string;
    slug: string;
    priority: string;
    kind: string;
    score: number;
  }[];
  benchmarks?: {
    domain: string;
    is_ours: boolean;
    pages: number;
    avg_word_count: number;
    pages_with_faq: number;
    location_pages: number;
    pages_with_schema: number;
  }[];
}

export interface VisibilitySummary {
  sample: number;
  ours: number;
  competitor_avg: number | null;
  top_competitor: number | null;
  top_domain: string | null;
  by_domain: Record<string, number>;
}

export interface RunMetrics {
  run_id: number;
  date: string;
  region_name: string;
  seo: VisibilitySummary | null;
  aeo: VisibilitySummary | null;
  keywords: number;
  high_value: number;
  recommendations: number;
  pages_crawled: number;
}

export interface GapTheme {
  id: string;
  label: string;
  keywords: number;
  uncovered: number;
  gap_pct: number;
  avg_score: number;
  top_keyword: string;
}

export interface OverviewKeyword {
  keyword: string;
  score: number;
  intent: string;
  region_name: string;
  volume: number | null;
  demand_estimate: number;
  demand_source: string;
  competition: number;
  competition_level: "Low" | "Medium" | "High";
  competition_basis: "serp" | "difficulty" | "coverage";
  gap_type: string;
  our_position: number | null;
}

export interface OverviewRecommendation {
  rank: number;
  title: string;
  why: string;
  page_type: string;
  priority: string;
  kind: string;
  score: number;
  target_keyword: string;
  slug: string;
  region_name: string;
  generated_by: "ai" | "rules";
}

export interface OverviewCompetitor {
  domain: string;
  is_ours: boolean;
  pages: number;
  blocked_reason: string | null;
  pages_delta: number | null;
  seo_visibility: number | null;
  aeo_visibility: number | null;
  topic_coverage: number | null;
}

export interface Overview {
  project: Project;
  runs_total: number;
  range_days: number;
  latest_run: Run | null;
  latest: RunMetrics | null;
  trend: RunMetrics[];
  content_gaps: GapTheme[];
  top_keywords: OverviewKeyword[];
  recommendations: OverviewRecommendation[];
  competitors: OverviewCompetitor[];
  regions: { count: number; analyzed: string[] };
  notifications: { run_id: number; status: string; region_name: string; created_at: string; finished_at: string | null; top_score: number | null }[];
}

// ------------------------------------------------------------------ formatting

export const GAP_LABEL: Record<string, string> = {
  new_page: "New page",
  improve_page: "Improve page",
  location_gap: "Location gap",
  defend: "Defend",
};

export const STAGES = [
  { id: "collect", label: "Collect", detail: "Crawl sites" },
  { id: "analyze", label: "Analyze", detail: "Content & gaps" },
  { id: "discover", label: "Discover", detail: "Keywords & SERPs" },
  { id: "score", label: "Score", detail: "Opportunities" },
  { id: "recommend", label: "Recommend", detail: "AI strategy" },
  { id: "aeo", label: "AEO", detail: "AI answer visibility" },
] as const;

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function fmtDay(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function fmtNum(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return n.toLocaleString();
}

export function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    return (u.hostname.replace(/^www\./, "") + u.pathname).replace(/\/$/, "");
  } catch {
    return url;
  }
}
