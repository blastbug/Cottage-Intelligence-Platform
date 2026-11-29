"""Dashboard overview, computed from stored runs.

Everything here is derived from data the pipeline collected: SERP rows, AEO checks, crawl snapshots,
scored opportunities. Nothing is estimated or filled in for display.

* SEO visibility of a domain = % of the run's SERP-checked keywords where it appears in the top 10.
* AEO visibility of a domain = % of the run's AI answers that mention or cite it.
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import AeoCheck, CrawlSnapshot, Keyword, Opportunity, Recommendation, Run, SerpResult
from .regions import REGIONS, get_region, places_in

# Buyer-journey themes used to group keyword opportunities. A keyword may belong to several themes.
THEMES: list[tuple[str, str, re.Pattern | None]] = [
    ("regional", "Regional pages (Ontario)", None),  # keyword names an Ontario place, or is a location gap
    ("pricing", "Pricing & cost information", re.compile(
        r"(\bprice[sd]?\b|\bpricing\b|\bcosts?\b|\bbudget\b|\bcheap\b|\baffordable\b|\bquotes?\b|\bunder \$?\d|\$\d)")),
    ("compare", "Product comparisons", re.compile(
        r"\b(vs\.?|versus|compare[ds]?|comparison|best|alternatives?|differences?|reviews?)\b")),
    ("financing", "Financing & ownership", re.compile(
        r"\b(financ\w*|mortgages?|loans?|insurance|tax(es)?|rental|airbnb|resale|investment|roi)\b")),
    ("faq", "FAQ / buyer guidance", re.compile(
        r"\b(permits?|zoning|by-?laws?|how|what|why|when|can|does|do|need|timelines?|process|foundations?|"
        r"delivery|install\w*|winteri[sz]\w*|septic|hydro|lots?|land)\b")),
    ("models", "Models & floor plans", re.compile(
        r"\b(models?|floor ?plans?|plans|bunkies?|cabins?|kits?|designs?|bedrooms?|lofts?|a-frames?|tiny homes?|"
        r"guest ?house|garden suites?|sq ?ft|square f(?:ee|oo)t)\b")),
]

UNCOVERED = ("new_page", "location_gap")


def _utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _iso(dt: datetime | None) -> str | None:
    dt = _utc(dt)
    return dt.isoformat() if dt else None


def _matches(domain: str, target: str) -> bool:
    return domain == target or domain.endswith("." + target)


def _summarise(by_domain: dict[str, float], ours: str, comps: list[str], n: int) -> dict:
    comp_vals = {d: by_domain.get(d, 0.0) for d in comps}
    top = max(comp_vals.items(), key=lambda kv: kv[1]) if comp_vals else (None, None)
    return {
        "sample": n,
        "ours": by_domain.get(ours, 0.0),
        "competitor_avg": round(sum(comp_vals.values()) / len(comp_vals), 1) if comp_vals else None,
        "top_competitor": top[1],
        "top_domain": top[0],
        "by_domain": by_domain,
    }


def _seo(db: Session, run_id: int, ours: str, comps: list[str]) -> dict | None:
    checked = db.scalars(select(Keyword.id).where(Keyword.run_id == run_id, Keyword.serp_checked.is_(True))).all()
    if not checked:
        return None
    rows = db.execute(
        select(SerpResult.keyword_id, SerpResult.domain, SerpResult.is_ours)
        .where(SerpResult.run_id == run_id, SerpResult.position <= 10)
    ).all()
    hits: dict[str, set[int]] = {d: set() for d in [ours, *comps]}
    for kid, dom, is_ours in rows:
        if is_ours:
            hits[ours].add(kid)
            continue
        for c in comps:
            if _matches(dom, c):
                hits[c].add(kid)
    n = len(checked)
    return _summarise({d: round(100 * len(v) / n, 1) for d, v in hits.items()}, ours, comps, n)


def _aeo(db: Session, run_id: int, ours: str, comps: list[str]) -> dict | None:
    checks = db.scalars(select(AeoCheck).where(AeoCheck.run_id == run_id)).all()
    if not checks:
        return None
    n = len(checks)
    by = {ours: sum(1 for c in checks if c.mentioned or c.cited)}
    for d in comps:
        by[d] = sum(
            1 for c in checks
            if d in (c.competitors_mentioned or []) or any(_matches(x, d) for x in (c.cited_domains or []))
        )
    return _summarise({d: round(100 * v / n, 1) for d, v in by.items()}, ours, comps, n)


def run_metrics(db: Session, run: Run) -> dict:
    snaps = db.scalars(select(CrawlSnapshot).where(CrawlSnapshot.run_id == run.id)).all()
    ours = next((s.domain for s in snaps if s.is_ours), "")
    comps = [s.domain for s in snaps if not s.is_ours]
    counts = (run.summary or {}).get("counts") or {}
    return {
        "run_id": run.id,
        "date": _iso(run.finished_at or run.created_at),
        "region_name": get_region(run.region).name,
        "seo": _seo(db, run.id, ours, comps),
        "aeo": _aeo(db, run.id, ours, comps),
        "keywords": counts.get("keywords", 0),
        "high_value": counts.get("high_value_opportunities", 0),
        "recommendations": counts.get("recommendations", 0),
        "pages_crawled": counts.get("pages_crawled", 0),
    }


def _competition_level(raw: float) -> str:
    # The score component is "weak competition" (higher = easier to win).
    return "Low" if raw >= 62 else "Medium" if raw >= 45 else "High"


THEME_MIN_KEYWORDS = 3  # a share of one or two keywords is noise, e.g. "100%" from a single keyword


def _themes(opps: list[tuple[Opportunity, Keyword]]) -> list[dict]:
    out = []
    for theme_id, label, pattern in THEMES:
        members = []
        for o, k in opps:
            kw = k.keyword.lower()
            hit = (o.gap_type == "location_gap" or bool(places_in(kw))) if pattern is None else bool(pattern.search(kw))
            if hit:
                members.append((o, k))
        if len(members) < THEME_MIN_KEYWORDS:
            continue
        uncovered = [m for m in members if m[0].gap_type in UNCOVERED]
        top = max(members, key=lambda m: m[0].score)
        out.append({
            "id": theme_id,
            "label": label,
            "keywords": len(members),
            "uncovered": len(uncovered),
            "gap_pct": round(100 * len(uncovered) / len(members)),
            "avg_score": round(sum(m[0].score for m in members) / len(members), 1),
            "top_keyword": top[1].keyword,
        })
    return sorted(out, key=lambda t: (-t["gap_pct"], -t["keywords"]))


def build(db: Session, days: int) -> dict:
    completed = db.scalars(select(Run).where(Run.status == "completed").order_by(Run.id)).all()
    latest = completed[-1] if completed else None
    since = datetime.now(timezone.utc) - timedelta(days=days) if days else None
    window = [r for r in completed if since is None or _utc(r.finished_at or r.created_at) >= since][-30:]

    data: dict = {
        "range_days": days,
        "latest": None,
        "trend": [run_metrics(db, r) for r in window],
        "content_gaps": [],
        "top_keywords": [],
        "recommendations": [],
        "competitors": [],
        "regions": {"count": len(REGIONS), "analyzed": sorted({get_region(r.region).name for r in completed})},
        "notifications": [
            {"run_id": r.id, "status": r.status, "stage": r.stage, "progress": r.progress,
             "region_name": get_region(r.region).name, "created_at": _iso(r.created_at),
             "finished_at": _iso(r.finished_at), "top_score": (r.summary or {}).get("top_score"), "error": r.error}
            for r in db.scalars(select(Run).order_by(Run.id.desc()).limit(6)).all()
        ],
    }
    if not latest:
        return data

    latest_m = next((m for m in data["trend"] if m["run_id"] == latest.id), None) or run_metrics(db, latest)
    data["latest"] = latest_m

    opps = db.execute(
        select(Opportunity, Keyword).join(Keyword, Keyword.id == Opportunity.keyword_id)
        .where(Opportunity.run_id == latest.id).order_by(Opportunity.score.desc())
    ).all()
    data["content_gaps"] = _themes(opps)
    data["top_keywords"] = [
        {"keyword": k.keyword, "score": o.score, "intent": k.intent, "region_name": get_region(k.region).name,
         "volume": k.volume, "demand_estimate": k.demand_estimate, "demand_source": k.demand_source,
         "competition": round(o.breakdown.get("competition", 0)),
         "competition_level": _competition_level(o.breakdown.get("competition", 0)),
         "competition_basis": "serp" if k.serp_checked else "difficulty" if k.difficulty is not None else "coverage",
         "gap_type": o.gap_type, "our_position": o.our_position}
        for o, k in opps[:6]
    ]

    recs = db.scalars(
        select(Recommendation).where(Recommendation.run_id == latest.id).order_by(Recommendation.rank).limit(4)
    ).all()
    data["recommendations"] = [
        {"rank": r.rank, "title": r.title, "why": r.why, "page_type": r.page_type, "priority": r.priority,
         "kind": r.kind, "score": r.score, "target_keyword": r.target_keyword, "slug": r.slug,
         "region_name": get_region(r.region).name, "generated_by": r.generated_by}
        for r in recs
    ]

    analysis = (latest.summary or {}).get("analysis") or {}
    topics = analysis.get("topics") or []
    snaps = db.scalars(select(CrawlSnapshot).where(CrawlSnapshot.run_id == latest.id).order_by(CrawlSnapshot.id)).all()
    seo_by = (latest_m["seo"] or {}).get("by_domain", {})
    aeo_by = (latest_m["aeo"] or {}).get("by_domain", {})
    rows = []
    for s in snaps:
        if s.is_ours:
            covered = sum(1 for t in topics if t.get("our_pages", 0) > 0)
        else:
            covered = sum(1 for t in topics if (t.get("competitor_pages") or {}).get(s.domain, 0) > 0)
        diff = s.diff or None
        rows.append({
            "domain": s.domain, "is_ours": s.is_ours, "pages": s.pages_count,
            "blocked_reason": (s.stats or {}).get("blocked_reason"),
            "pages_delta": (diff["new_count"] - diff["removed_count"]) if diff else None,
            "seo_visibility": seo_by.get(s.domain) if latest_m["seo"] else None,
            "aeo_visibility": aeo_by.get(s.domain) if latest_m["aeo"] else None,
            "topic_coverage": round(100 * covered / len(topics)) if topics and s.pages_count else None,
        })
    data["competitors"] = sorted(
        rows, key=lambda r: (-(r["seo_visibility"] or 0), -(r["topic_coverage"] or 0), not r["is_ours"])
    )
    return data
