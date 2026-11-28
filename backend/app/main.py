from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from datetime import timezone

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import jobs, overview as overview_mod
from .config import get_settings
from .crawler import normalize_domain, start_url_for
from .db import get_db, init_db, session_scope
from .models import (
    AeoCheck, Competitor, CrawlSnapshot, Insight, Keyword, Opportunity, Project, Recommendation, Run, SerpResult,
)
from .pipeline import default_aeo_questions
from .regions import REGIONS, get_region

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
settings = get_settings()


def _ensure_project() -> None:
    with session_scope() as db:
        if not db.scalars(select(Project).limit(1)).first():
            db.add(Project(name=settings.our_brand, our_domain=normalize_domain(settings.our_domain)))


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    _ensure_project()
    jobs.recover_interrupted_runs()
    yield


app = FastAPI(title="My Own Cottage — AI Growth Intelligence API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
    allow_methods=["*"],
    allow_headers=["*"],
)


def project_of(db: Session) -> Project:
    return db.scalars(select(Project).order_by(Project.id).limit(1)).one()


def run_or_404(db: Session, run_id: int) -> Run:
    run = db.get(Run, run_id)
    if not run:
        raise HTTPException(404, "Run not found")
    return run


def _iso(dt) -> str | None:
    """ISO-8601 with an explicit UTC offset (SQLite returns naive datetimes that are stored as UTC)."""
    if not dt:
        return None
    return (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).isoformat()


def run_dict(run: Run, full: bool = False) -> dict:
    d = {
        "id": run.id,
        "status": run.status,
        "stage": run.stage,
        "progress": run.progress,
        "region": run.region,
        "region_name": get_region(run.region).name,
        "competitors": run.params.get("competitors", []),
        "params": run.params,
        "error": run.error,
        "created_at": _iso(run.created_at),
        "finished_at": _iso(run.finished_at),
        "counts": (run.summary or {}).get("counts"),
        "top_score": (run.summary or {}).get("top_score"),
        "executive_summary": (run.summary or {}).get("executive_summary"),
        "recommendations_by": (run.summary or {}).get("recommendations_by"),
        "serp_provider": (run.summary or {}).get("serp_provider"),
        "usage": (run.summary or {}).get("usage"),
    }
    if full:
        d["log"] = run.log
    return d


# --------------------------------------------------------------------------- system


@app.get("/api/health")
def health():
    return {
        "ok": True,
        "ai_enabled": settings.ai_available,
        "model": settings.anthropic_model if settings.ai_available else None,
        "serp_provider": settings.serp_provider,
        "keyword_metrics": "dataforseo" if settings.dataforseo_available else None,
        "active_run_id": jobs.active_run_id(),
        "crawler": {
            "user_agent": settings.crawler_user_agent,
            "concurrency": settings.crawler_concurrency,
            "delay_seconds": settings.crawler_delay_seconds,
            "respects_robots": True,
        },
        "database": settings.database_url.split(":", 1)[0].split("+", 1)[0],
    }


@app.get("/api/regions")
def regions():
    return [{"id": r.id, "name": r.name, "serp_city": r.serp_city, "places": list(r.places)} for r in REGIONS]


# --------------------------------------------------------------------------- project & competitors


class ProjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    our_domain: str = Field(min_length=3, max_length=255)


class CompetitorIn(BaseModel):
    url: str = Field(min_length=3, max_length=1000)
    label: str = ""


def project_dict(p: Project) -> dict:
    return {
        "id": p.id,
        "name": p.name,
        "our_domain": p.our_domain,
        "competitors": [{"id": c.id, "domain": c.domain, "start_url": c.start_url, "label": c.label} for c in p.competitors],
    }


@app.get("/api/project")
def get_project(db: Session = Depends(get_db)):
    return project_dict(project_of(db))


@app.put("/api/project")
def put_project(body: ProjectIn, db: Session = Depends(get_db)):
    p = project_of(db)
    p.name = body.name.strip()
    p.our_domain = normalize_domain(body.our_domain)
    db.commit()
    return project_dict(p)


def _upsert_competitor(db: Session, p: Project, url: str, label: str = "") -> Competitor:
    domain = normalize_domain(url)
    if not domain or "." not in domain:
        raise HTTPException(422, f"Not a valid website: {url}")
    if domain == p.our_domain:
        raise HTTPException(422, "That is your own domain")
    existing = next((c for c in p.competitors if c.domain == domain), None)
    if existing:
        return existing
    c = Competitor(domain=domain, start_url=start_url_for(url), label=label or domain)
    p.competitors.append(c)
    return c


@app.post("/api/competitors")
def add_competitor(body: CompetitorIn, db: Session = Depends(get_db)):
    p = project_of(db)
    _upsert_competitor(db, p, body.url, body.label)
    db.commit()
    return project_dict(p)


@app.delete("/api/competitors/{competitor_id}")
def delete_competitor(competitor_id: int, db: Session = Depends(get_db)):
    c = db.get(Competitor, competitor_id)
    if not c:
        raise HTTPException(404, "Competitor not found")
    db.delete(c)
    db.commit()
    return project_dict(project_of(db))


# --------------------------------------------------------------------------- runs


class RunIn(BaseModel):
    competitors: list[str] = Field(default_factory=list, max_length=8)
    region: str = "ontario"
    max_pages: int = Field(default=40, ge=5, le=200)
    serp_keywords: int = Field(default=12, ge=0, le=40)
    seed_topics: list[str] = Field(default_factory=list, max_length=20)
    include_aeo: bool = True
    aeo_questions: list[str] = Field(default_factory=list, max_length=10)


@app.post("/api/runs", status_code=201)
def create_run(body: RunIn, db: Session = Depends(get_db)):
    if jobs.active_run_id():
        raise HTTPException(409, "An analysis is already running. Wait for it to finish.")
    p = project_of(db)
    urls = [u for u in body.competitors if u.strip()] or [c.start_url for c in p.competitors]
    if not urls:
        raise HTTPException(422, "Add at least one competitor URL")
    starts = []
    for u in urls:
        c = _upsert_competitor(db, p, u)
        starts.append(c.start_url)
    run = Run(
        project_id=p.id,
        region=get_region(body.region).id,
        params={
            "competitors": list(dict.fromkeys(starts)),
            "max_pages": body.max_pages,
            "serp_keywords": body.serp_keywords,
            "seed_topics": [s.strip() for s in body.seed_topics if s.strip()],
            "include_aeo": body.include_aeo,
            "aeo_questions": [q.strip() for q in body.aeo_questions if q.strip()],
        },
    )
    db.add(run)
    db.commit()
    jobs.submit(run.id)
    return run_dict(run, full=True)


@app.get("/api/runs")
def list_runs(db: Session = Depends(get_db)):
    runs = db.scalars(select(Run).order_by(Run.id.desc()).limit(50)).all()
    return [run_dict(r) for r in runs]


@app.get("/api/runs/{run_id}")
def get_run(run_id: int, db: Session = Depends(get_db)):
    return run_dict(run_or_404(db, run_id), full=True)


@app.get("/api/runs/{run_id}/opportunities")
def opportunities(
    run_id: int,
    region: str | None = None,
    intent: str | None = None,
    gap_type: str | None = None,
    min_score: float = 0,
    db: Session = Depends(get_db),
):
    run_or_404(db, run_id)
    q = (
        select(Opportunity, Keyword).join(Keyword, Keyword.id == Opportunity.keyword_id)
        .where(Opportunity.run_id == run_id, Opportunity.score >= min_score)
        .order_by(Opportunity.score.desc())
    )
    if region and region != "all":
        q = q.where(Keyword.region == region)
    if intent:
        q = q.where(Keyword.intent == intent)
    if gap_type:
        q = q.where(Opportunity.gap_type == gap_type)
    rows = db.execute(q).all()
    return [
        {
            "id": o.id, "keyword": k.keyword, "cluster": k.cluster, "intent": k.intent, "region": k.region,
            "region_name": get_region(k.region).name, "source": k.source, "score": o.score, "breakdown": o.breakdown,
            "gap_type": o.gap_type, "our_best_url": o.our_best_url, "our_position": o.our_position,
            "competitors_covering": o.competitors_covering, "evidence": o.evidence, "volume": k.volume,
            "difficulty": k.difficulty, "demand_estimate": k.demand_estimate, "demand_source": k.demand_source,
            "rationale": k.rationale, "serp_checked": k.serp_checked, "keyword_id": k.id,
        }
        for o, k in rows
    ]


@app.get("/api/runs/{run_id}/recommendations")
def recommendations(run_id: int, db: Session = Depends(get_db)):
    run = run_or_404(db, run_id)
    recs = db.scalars(select(Recommendation).where(Recommendation.run_id == run_id).order_by(Recommendation.rank)).all()
    insights = db.scalars(select(Insight).where(Insight.run_id == run_id).order_by(Insight.id)).all()
    return {
        "executive_summary": (run.summary or {}).get("executive_summary"),
        "generated_by": (run.summary or {}).get("recommendations_by"),
        "recommendations": [
            {
                "id": r.id, "rank": r.rank, "kind": r.kind, "title": r.title, "target_keyword": r.target_keyword,
                "secondary_keywords": r.secondary_keywords, "slug": r.slug, "page_type": r.page_type,
                "region": r.region, "region_name": get_region(r.region).name, "why": r.why, "outline": r.outline,
                "competitors_to_beat": r.competitors_to_beat, "aeo_notes": r.aeo_notes, "priority": r.priority,
                "effort": r.effort, "score": r.score, "generated_by": r.generated_by,
            }
            for r in recs
        ],
        "insights": [
            {"id": i.id, "kind": i.kind, "title": i.title, "detail": i.detail, "competitor": i.competitor}
            for i in insights
        ],
    }


@app.get("/api/runs/{run_id}/serp")
def serp_results(run_id: int, db: Session = Depends(get_db)):
    run_or_404(db, run_id)
    kws = db.scalars(select(Keyword).where(Keyword.run_id == run_id, Keyword.serp_checked.is_(True))).all()
    results = db.scalars(select(SerpResult).where(SerpResult.run_id == run_id).order_by(SerpResult.position)).all()
    by_kw: dict[int, list] = {}
    for r in results:
        by_kw.setdefault(r.keyword_id, []).append(
            {"position": r.position, "url": r.url, "domain": r.domain, "title": r.title, "is_ours": r.is_ours,
             "is_tracked_competitor": r.is_tracked_competitor, "kind": r.result_kind, "page_age": r.page_age}
        )
    out = []
    for k in kws:
        rows = by_kw.get(k.id, [])
        out.append({
            "keyword_id": k.id, "keyword": k.keyword, "intent": k.intent, "region": k.region,
            "provider": results[0].provider if results else None,
            "location": next((r.location for r in results if r.keyword_id == k.id), None),
            "our_position": next((r["position"] for r in rows if r["is_ours"]), None),
            "results": rows,
        })
    # Domain share of voice across all collected SERPs (top 10).
    share: dict[str, dict] = {}
    for r in results:
        if r.position > 10:
            continue
        s = share.setdefault(r.domain, {"domain": r.domain, "appearances": 0, "best": 99, "kind": r.result_kind,
                                         "is_ours": r.is_ours, "is_tracked_competitor": r.is_tracked_competitor})
        s["appearances"] += 1
        s["best"] = min(s["best"], r.position)
    return {
        "keywords": sorted(out, key=lambda x: x["keyword"]),
        "share_of_voice": sorted(share.values(), key=lambda s: (-s["appearances"], s["best"]))[:20],
    }


@app.get("/api/runs/{run_id}/analysis")
def analysis(run_id: int, db: Session = Depends(get_db)):
    run = run_or_404(db, run_id)
    return (run.summary or {}).get("analysis") or {}


@app.get("/api/runs/{run_id}/competitors")
def run_competitors(run_id: int, db: Session = Depends(get_db)):
    run_or_404(db, run_id)
    snaps = db.scalars(select(CrawlSnapshot).where(CrawlSnapshot.run_id == run_id).order_by(CrawlSnapshot.id)).all()
    out = []
    for s in snaps:
        pages = sorted(s.pages, key=lambda p: (p.page_type != "home", -p.word_count))
        out.append({
            "snapshot_id": s.id, "domain": s.domain, "is_ours": s.is_ours, "pages_count": s.pages_count,
            "stats": s.stats, "diff": s.diff, "created_at": _iso(s.created_at),
            "pages": [
                {"url": p.url, "title": p.title, "page_type": p.page_type, "word_count": p.word_count,
                 "has_faq": p.has_faq, "schema_types": p.schema_types, "places": p.places[:8],
                 "meta_description": bool(p.meta_description), "h1": p.h1}
                for p in pages[:200]
            ],
        })
    return out


@app.get("/api/history")
def history(db: Session = Depends(get_db)):
    """Crawl timeline per domain: page counts, content depth and changes between crawls."""
    snaps = db.scalars(select(CrawlSnapshot).where(CrawlSnapshot.pages_count > 0).order_by(CrawlSnapshot.id)).all()
    by_domain: dict[str, dict] = {}
    for s in snaps:
        d = by_domain.setdefault(s.domain, {"domain": s.domain, "is_ours": s.is_ours, "snapshots": []})
        d["snapshots"].append({
            "snapshot_id": s.id, "run_id": s.run_id, "created_at": _iso(s.created_at), "pages": s.pages_count,
            "avg_word_count": s.stats.get("avg_word_count"), "pages_with_faq": s.stats.get("pages_with_faq"),
            "location_pages": s.stats.get("page_types", {}).get("location", 0),
            "new": (s.diff or {}).get("new_count"), "removed": (s.diff or {}).get("removed_count"),
            "changed": (s.diff or {}).get("changed_count"),
            "new_pages": (s.diff or {}).get("new_pages", [])[:10],
            "changed_pages": (s.diff or {}).get("changed_pages", [])[:10],
        })
    return sorted(by_domain.values(), key=lambda d: (not d["is_ours"], d["domain"]))


@app.get("/api/aeo")
def aeo(db: Session = Depends(get_db)):
    checks = db.scalars(select(AeoCheck).order_by(AeoCheck.id.desc()).limit(200)).all()
    trend: dict[int, dict] = {}
    for c in checks:
        t = trend.setdefault(c.run_id or 0, {"run_id": c.run_id, "date": _iso(c.created_at), "questions": 0, "visible": 0})
        t["questions"] += 1
        t["visible"] += int(c.mentioned or c.cited)
    competitor_counts: dict[str, int] = {}
    domain_counts: dict[str, int] = {}
    latest_run = checks[0].run_id if checks else None
    for c in checks:
        if c.run_id != latest_run:
            continue
        for d in c.competitors_mentioned:
            competitor_counts[d] = competitor_counts.get(d, 0) + 1
        for d in c.cited_domains:
            domain_counts[d] = domain_counts.get(d, 0) + 1
    return {
        "default_questions": default_aeo_questions("ontario"),
        "trend": sorted(trend.values(), key=lambda t: t["run_id"] or 0),
        "latest_run_id": latest_run,
        "top_cited_domains": sorted(({"domain": d, "count": n} for d, n in domain_counts.items()), key=lambda x: -x["count"])[:15],
        "competitor_mentions": competitor_counts,
        "checks": [
            {"id": c.id, "run_id": c.run_id, "engine": c.engine, "question": c.question, "mentioned": c.mentioned,
             "cited": c.cited, "cited_domains": c.cited_domains, "competitors_mentioned": c.competitors_mentioned,
             "answer_excerpt": c.answer_excerpt, "created_at": _iso(c.created_at)}
            for c in checks
        ],
    }


@app.get("/api/dashboard")
def dashboard(db: Session = Depends(get_db)):
    p = project_of(db)
    latest = db.scalars(select(Run).where(Run.status == "completed").order_by(Run.id.desc()).limit(1)).first()
    runs_total = db.scalar(select(func.count(Run.id))) or 0
    data: dict = {"project": project_dict(p), "runs_total": runs_total, "latest_run": run_dict(latest) if latest else None}
    if latest:
        opps = db.execute(
            select(Opportunity, Keyword).join(Keyword, Keyword.id == Opportunity.keyword_id)
            .where(Opportunity.run_id == latest.id).order_by(Opportunity.score.desc())
        ).all()
        buckets = {"80-100": 0, "70-79": 0, "60-69": 0, "50-59": 0, "<50": 0}
        for o, _ in opps:
            b = "80-100" if o.score >= 80 else "70-79" if o.score >= 70 else "60-69" if o.score >= 60 else "50-59" if o.score >= 50 else "<50"
            buckets[b] += 1
        by_gap: dict[str, int] = {}
        for o, _ in opps:
            by_gap[o.gap_type] = by_gap.get(o.gap_type, 0) + 1
        data["score_distribution"] = [{"bucket": k, "count": v} for k, v in buckets.items()]
        data["gap_types"] = [{"gap_type": k, "count": v} for k, v in sorted(by_gap.items(), key=lambda kv: -kv[1])]
        data["top_opportunities"] = [
            {"keyword": k.keyword, "score": o.score, "gap_type": o.gap_type, "intent": k.intent,
             "region_name": get_region(k.region).name, "our_position": o.our_position}
            for o, k in opps[:8]
        ]
        recs = db.scalars(select(Recommendation).where(Recommendation.run_id == latest.id).order_by(Recommendation.rank).limit(5)).all()
        data["top_recommendations"] = [
            {"rank": r.rank, "title": r.title, "target_keyword": r.target_keyword, "slug": r.slug,
             "priority": r.priority, "kind": r.kind, "score": r.score}
            for r in recs
        ]
        snaps = db.scalars(select(CrawlSnapshot).where(CrawlSnapshot.run_id == latest.id)).all()
        data["benchmarks"] = [
            {"domain": s.domain, "is_ours": s.is_ours, "pages": s.pages_count,
             "avg_word_count": s.stats.get("avg_word_count", 0), "pages_with_faq": s.stats.get("pages_with_faq", 0),
             "location_pages": s.stats.get("page_types", {}).get("location", 0),
             "pages_with_schema": s.stats.get("pages_with_schema", 0)}
            for s in snaps
        ]
    return data


@app.get("/api/overview")
def overview(days: int = Query(30, ge=0, le=3650), db: Session = Depends(get_db)):
    """Everything the dashboard shows, computed from stored runs. days=0 means all time."""
    p = project_of(db)
    latest = db.scalars(select(Run).where(Run.status == "completed").order_by(Run.id.desc()).limit(1)).first()
    data = overview_mod.build(db, days)
    data["project"] = project_dict(p)
    data["runs_total"] = db.scalar(select(func.count(Run.id))) or 0
    data["latest_run"] = run_dict(latest) if latest else None
    return data
