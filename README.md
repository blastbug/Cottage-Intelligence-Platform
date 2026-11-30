# My Own Cottage — AI Growth Intelligence (prototype)

A working organic-growth system for an Ontario prefab cottage builder. It runs one complete workflow end to end:

```
Competitor URLs ─► Collect ─► Analyze ─► Discover ─► Score ─► Recommend ─► AEO check
                   crawl      content    keywords +   0–100    AI page     who AI
                   sites      gaps       live SERPs   model    plan        assistants cite
```

Nothing in the dashboard is mock data. Each number comes from a crawl, a search result or a model call made during the run, and the report shows where it came from.

## Features

| Feature | Status | How it works |
|---|---|---|
| Professional dashboard | ✅ | Next.js 16 · TypeScript · Tailwind 4 · shadcn-style components · Recharts. Dark "lake at dusk" theme, 12 screens (see below) |
| Real competitor crawler | ✅ | Async, sitemap-first, obeys robots.txt, throttled. Extracts titles, headings, word count, schema.org types, FAQ blocks, places, images, internal links |
| SERP data collection | ✅ | Live results localised to an Ontario city. Uses Claude web search by default, or Google organic via DataForSEO when credentials are set |
| Keyword opportunity discovery | ✅ | Competitor topic gaps and location gaps, expanded by Claude into the queries buyers actually type |
| Content gap analysis | ✅ | Topic × domain coverage matrix, location gaps, page-type matrix, technical benchmarks |
| AI strategic recommendations | ✅ | Claude (structured output) returns a ranked page plan: slug, outline, evidence, competitors to beat, AEO notes |
| Opportunity scoring | ✅ | Transparent weighted model. Every component appears in the UI |
| Regional market filtering | ✅ | 8 Ontario regions drive SERP location, keyword focus and filters |
| Historical competitor tracking | ✅ | Every crawl is a snapshot. Re-runs show new, changed and removed pages, plus trend charts |
| AEO visibility monitoring | ✅ | Asks the questions buyers ask (with live web search) and records whether you, or competitors, are mentioned or cited |
| Automated email reports, team management, publishing | Later phase | — |

### Opportunity score

```
score = 0.30·demand + 0.25·content gap + 0.20·buyer intent + 0.15·weak competition + 0.10·regional fit
```

- **Demand**: measured monthly volume when DataForSEO is connected (`25·log10(volume+1)`). Otherwise a 1–5 relative estimate from Claude, and the UI labels it as an estimate.
- **Content gap**: whether we already rank (from the SERP) and whether we have a page targeting the query (from our crawl).
- **Weak competition**: the share of directory, forum and marketplace results in the top 10, how many tracked competitors rank, and keyword difficulty when available.
- **Intent / regional fit**: transactional and local queries score higher, as do queries that name a place.

### Screens

| Sidebar item | What it shows |
|---|---|
| Dashboard | KPI cards (search visibility, high-value opportunities, tracked keywords, AEO visibility) with trends, visibility trend vs competitors, AI recommendations, content-gap themes, top keywords, competitor overview. Date-range filter. |
| SEO & AEO Performance | Live SERPs and share of voice; AI-answer mention and citation checks |
| Keyword Intelligence | Every scored keyword with filters and the full score breakdown |
| Competitor Analysis | Tracked competitors, crawl history per run, detected page changes, crawled pages |
| Content Gap Analysis | Topic × domain matrix, location gaps, page types, technical benchmarks |
| Regional Opportunities | The 8 Ontario markets: keywords and location gaps per region |
| Page Recommendations | Ranked page plan with outline, evidence and AEO notes |
| Reports | Every run as a full report, including the live pipeline log |
| Data Pipeline | Start an analysis (competitor URLs → collect → analyze → discover → recommend) |
| AI Agents | The six workflows, their engine (AI or code) and their status in the latest run |
| Integrations / Settings | Connected data sources, planned ones, crawling policy, business details |

Every number comes from stored runs (`GET /api/overview` computes the dashboard). Panels whose data source isn't connected say so instead of showing placeholders.

## Run it (Windows)

Requirements: **Python 3.13** (FastAPI's dependencies don't yet run on 3.15 alphas) and Node 20+.

```powershell
# 1. Backend (first run creates .venv and installs dependencies, then .env from .env.example)
.\start-backend.ps1          # → http://localhost:8000  (API docs at /docs)

# 2. Add your key to .env, then restart the backend
#    ANTHROPIC_API_KEY=sk-ant-...

# 3. Dashboard (second terminal)
.\start-frontend.ps1         # → http://localhost:3001  (optimized build; add -Dev for live reload while editing)
```

Then open **New analysis**, paste 2–4 competitor URLs, pick a region and click **Run analysis**. A run with three competitors at 40 pages each takes about 3–8 minutes. Progress and logs stream live.

Tests (offline: mock websites, no keys needed):

```powershell
.\.venv\Scripts\python.exe -m pytest backend\tests -q
```

### What works without keys

| Configured | Crawl + gap analysis | Keyword discovery | SERPs | Recommendations | AEO |
|---|---|---|---|---|---|
| Nothing | ✅ | Rule-based | — | Rule-based | — |
| `ANTHROPIC_API_KEY` | ✅ | Claude | Live web search | Claude | ✅ |
| + DataForSEO | ✅ | Claude + real volumes/KD | Google organic | Claude | ✅ |

The sidebar shows which data sources are connected.

### Sharing a public link

The dashboard is open on your own machine. Before you expose it (a tunnel, a server), give it an access password:

```powershell
Copy-Item frontend\.env.example frontend\.env.local    # then set DASHBOARD_PASSWORD=... in it
.\start-frontend.ps1                                   # restart the dashboard
```

Every page and every data request then needs the password. A visitor signs in once and stays signed in while they use the dashboard, reloads and new tabs included. After 30 minutes without activity (no mouse, keyboard or screen change) the dashboard locks and asks for the password again; set `DASHBOARD_IDLE_MINUTES` in the same file to change the period. Changing the password ends every open session. `frontend/.env.local` is ignored by git.

### Visitor log

The dashboard records who uses the shared link: the visitor's IP address and country, their browser, the time, and what they did (opened the link, wrong password, signed in, each screen viewed, changes such as starting an analysis, locked for inactivity). Open it at **http://localhost:3001/visitors**.

That page is for the owner only. It opens in a browser on the computer that runs the dashboard, after the usual password; through the public link the address answers "not found", and it has no menu entry. Events are stored as one line each in `frontend/data/visitor-log.jsonl` (ignored by git) and are not sent anywhere.

### Running cost (rough)

One run with 3 competitors, 12 SERP checks and 5 AEO questions uses about 17 web searches plus 3 reasoning calls. On Claude Opus 5.5 that is typically well under US$1. DataForSEO charges fractions of a cent per SERP or keyword.

## Architecture

```
frontend/  Next.js App Router — dashboard, analysis form, live run view, report tabs
  proxy.ts           optional password gate in front of every page and the /api/* proxy (lib/auth.ts, app/login)
  lib/idle.ts        inactivity lock: renews the session while the visitor is active, locks when they are not
  lib/visitors.ts    visitor log: written by proxy.ts and the routes under app/auth, shown by app/visitors (owner only)
backend/
  app/crawler.py     polite async crawler + SEO signal extraction
  app/textmine.py    topic/location/page-type coverage (page templates, brand and model names filtered out), covering-page detection
  app/serp.py        SERP providers (Claude web search, DataForSEO) + result classification
  app/ai.py          Claude API: structured outputs, web-search SERP capture, AEO answers
  app/scoring.py     opportunity model
  app/pipeline.py    the six-stage workflow, persisted stage by stage
  app/history.py     crawl-to-crawl diffs
  app/overview.py    dashboard metrics: visibility per run, gap themes, competitor table
  app/jobs.py        background execution (swap point for Celery)
  app/main.py        FastAPI routes
```

AI usage is a **set of structured workflows sharing one model**, not a swarm of autonomous agents. Each stage has one job, a schema-validated output, and a rule-based fallback. That keeps cost predictable and the results auditable.

### Path to production

| Prototype | Production |
|---|---|
| SQLite | PostgreSQL (`DATABASE_URL=postgresql+psycopg://…`), pgvector for semantic clustering |
| In-process job thread (`jobs.submit`) | Celery + Redis workers, scheduled weekly re-crawls (Celery beat) |
| httpx crawler | + Playwright fetcher for JavaScript-rendered competitor sites (`crawler.fetch_html` is the plug-in point) |
| Claude web search SERPs | DataForSEO (already implemented, switches on with credentials) |
| — | Google Search Console + GA4 APIs, so recommendations learn from real rankings and leads |
| Local run | Docker images on AWS (ECS/Fargate), CloudWatch + Sentry, GitHub Actions CI |

## Data notes

- The crawler identifies itself as `CottageGrowthBot`, respects `robots.txt`, and caps pages and request rate.
- Claude web search returns real, current results, but its ranking comes from Claude's search provider rather than Google. Use DataForSEO for Google positions.
- AEO checks use Claude. ChatGPT, Perplexity and Gemini checks are the same pattern with another API key.
