"""The end-to-end workflow:

    competitor URLs -> collect (crawl) -> analyze content -> discover keywords + collect SERPs
                    -> score opportunities -> AI recommendations -> AEO visibility

Each stage persists its output so the dashboard can show progress live and every number is auditable.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from sqlalchemy import delete, select

from . import ai, serp, textmine
from .config import get_settings
from .crawler import crawl_site, normalize_domain, snapshot_stats
from .db import session_scope
from .history import diff_snapshot
from .models import (
    AeoCheck, CrawlSnapshot, Insight, Keyword, Opportunity, Page, Project, Recommendation, Run, SerpResult,
)
from .regions import REGIONS, get_region, places_in
from .scoring import KeywordSignals, score

log = logging.getLogger(__name__)

STAGES = {
    "collect": (0.00, 0.35),
    "analyze": (0.35, 0.42),
    "discover": (0.42, 0.70),
    "score": (0.70, 0.74),
    "recommend": (0.74, 0.92),
    "aeo": (0.92, 1.00),
}

CORE_PRODUCT_TERMS = ("prefab cottage", "modular cottage", "prefab cabin", "bunkie")


class RunAborted(RuntimeError):
    pass


# --------------------------------------------------------------------------- run bookkeeping


def _update(run_id: int, **fields) -> None:
    with session_scope() as db:
        run = db.get(Run, run_id)
        for k, v in fields.items():
            setattr(run, k, v)


def _log(run_id: int, stage: str, message: str, level: str = "info") -> None:
    log.info("[run %s][%s] %s", run_id, stage, message)
    with session_scope() as db:
        run = db.get(Run, run_id)
        entry = {"ts": datetime.now(timezone.utc).isoformat(), "stage": stage, "level": level, "message": message}
        run.log = [*(run.log or []), entry][-400:]


def _progress(run_id: int, stage: str, fraction: float) -> None:
    lo, hi = STAGES[stage]
    _update(run_id, stage=stage, progress=round(lo + (hi - lo) * max(0.0, min(1.0, fraction)), 3))


def _merge_summary(run_id: int, **values) -> None:
    with session_scope() as db:
        run = db.get(Run, run_id)
        run.summary = {**(run.summary or {}), **values}


# --------------------------------------------------------------------------- stage 1: collect


def stage_collect(run_id: int) -> None:
    with session_scope() as db:
        run = db.get(Run, run_id)
        project = db.get(Project, run.project_id)
        targets = [(project.our_domain, True)] + [(u, False) for u in run.params.get("competitors", [])]
        max_pages = int(run.params.get("max_pages", 40))

    _progress(run_id, "collect", 0)
    crawled_competitors = 0
    for i, (target, is_ours) in enumerate(targets):
        label = "our site" if is_ours else "competitor"
        _log(run_id, "collect", f"Crawling {label} {target} (up to {max_pages} pages)")

        def say(msg: str, _i=i) -> None:
            _progress(run_id, "collect", (_i + 0.5) / len(targets))

        result = asyncio.run(crawl_site(target, max_pages=max_pages, progress=say))
        with session_scope() as db:
            snap = CrawlSnapshot(
                run_id=run_id,
                domain=result.domain,
                is_ours=is_ours,
                pages_count=len(result.pages),
                stats={
                    **snapshot_stats(result.pages),
                    "sitemap_urls": result.sitemap_urls_found,
                    "blocked_by_robots": result.blocked_by_robots,
                    "boilerplate_fragments": result.boilerplate_fragments,
                    "blocked_reason": result.blocked_reason,
                    "errors": result.errors[:10],
                },
            )
            snap.pages = [Page(**p.to_dict()) for p in result.pages]
            db.add(snap)
            db.flush()
            snap.diff = diff_snapshot(db, snap)
            diff = snap.diff
        msg = f"{result.domain}: {len(result.pages)} pages collected"
        if result.blocked_reason:
            msg += f" ({result.blocked_reason}; skipped)"
        if result.boilerplate_fragments:
            msg += f", {result.boilerplate_fragments} site-wide boilerplate fragments removed"
        if result.blocked_by_robots:
            msg += f", {result.blocked_by_robots} skipped (robots.txt)"
        if diff:
            msg += f" · since last crawl: +{diff['new_count']} new, -{diff['removed_count']} removed, {diff['changed_count']} changed"
        _log(run_id, "collect", msg, "info" if result.pages else "warning")
        if not is_ours and result.pages:
            crawled_competitors += 1
        _progress(run_id, "collect", (i + 1) / len(targets))

    if crawled_competitors == 0:
        raise RunAborted("No competitor pages could be collected. Check the URLs and that the sites are reachable.")


# --------------------------------------------------------------------------- helpers to load this run's crawl


def _run_pages(db, run_id: int) -> tuple[str, dict[str, list[Page]], list[Page], dict[str, dict]]:
    snaps = db.scalars(select(CrawlSnapshot).where(CrawlSnapshot.run_id == run_id)).all()
    our_domain = next((s.domain for s in snaps if s.is_ours), "")
    competitors = {s.domain: list(s.pages) for s in snaps if not s.is_ours and s.pages}
    ours = next((list(s.pages) for s in snaps if s.is_ours), [])
    stats = {s.domain: s.stats for s in snaps}
    return our_domain, competitors, ours, stats


# --------------------------------------------------------------------------- stage 2: analyze


def stage_analyze(run_id: int) -> None:
    _progress(run_id, "analyze", 0)
    with session_scope() as db:
        our_domain, comp_pages, our_pages, stats = _run_pages(db, run_id)
        topics = textmine.topic_coverage(comp_pages, our_pages, limit=60)
        locations = textmine.location_coverage(comp_pages, our_pages)
        page_types = textmine.page_type_matrix(stats, our_domain)

    gaps = [t for t in topics if t.our_pages == 0]
    loc_gaps = [l for l in locations if l["gap"]]
    _merge_summary(
        run_id,
        analysis={
            "our_domain": our_domain,
            "competitor_domains": list(comp_pages),
            "topics": [t.to_dict() for t in topics],
            "locations": locations[:60],
            "page_types": page_types,
            "benchmarks": stats,
        },
    )
    _log(
        run_id, "analyze",
        f"{len(topics)} competitor topics mapped, {len(gaps)} not covered by {our_domain}; "
        f"{len(loc_gaps)} location gaps",
    )
    _progress(run_id, "analyze", 1)


# --------------------------------------------------------------------------- stage 3: discover


def _guess_intent(k: str) -> str:
    low = k.lower()
    if re.search(r"\b(buy|for sale|order|quote|kit|kits)\b", low):
        return "transactional"
    if re.search(r"\b(cost|price|prices|pricing|best|vs|review|reviews|compare|companies|builders)\b", low):
        return "commercial"
    if re.search(r"\b(near me)\b", low) or places_in(low):
        return "local"
    if re.search(r"\b(how|what|why|guide|ideas|permit|permits|rules|can i|do i)\b", low):
        return "informational"
    return "commercial"


HEURISTIC_TOPIC_LIMIT = 24
HEURISTIC_LOCATION_LIMIT = 10  # with seeds and core terms this stays within the 45-keyword budget


def _coverage_demand(sites: int, pages: int) -> int:
    """Rule-based demand estimate (1-5) from how much competitors invest in a topic.

    Without search-volume data, the number of competitors and pages devoted to a topic is the best
    available signal. It is stored with demand_source="heuristic" and shown as an estimate.
    """
    if sites >= 2 and pages >= 8:
        return 5
    if (sites >= 2 and pages >= 4) or pages >= 8:
        return 4
    if sites >= 2 or pages >= 4:
        return 3
    return 2


def _heuristic_keywords(run_id: int, analysis: dict, region_id: str, seeds: list[str]) -> list[dict]:
    region = get_region(region_id)
    out: list[dict] = []
    for s in seeds:
        out.append({"keyword": s.lower(), "cluster": s.lower(), "source": "seed",
                    "demand_estimate": 4, "rationale": "Topic supplied by the business"})
    for term in CORE_PRODUCT_TERMS:
        out.append({"keyword": f"{term} ontario", "cluster": term, "source": "seed",
                    "demand_estimate": 4, "rationale": "Core product query"})
        out.append({"keyword": f"{term} cost ontario", "cluster": f"{term} pricing", "source": "seed",
                    "demand_estimate": 4, "rationale": "Core pricing query"})

    # Topics where a competitor has more pages than we do: gaps first, then pages to strengthen.
    behind = [t for t in analysis["topics"] if t["our_pages"] < max(t["competitor_pages"].values(), default=0)]
    for t in behind[:HEURISTIC_TOPIC_LIMIT]:
        sites, pages = t["competitor_domains"], t["total_competitor_pages"]
        out.append({
            "keyword": t["topic"], "cluster": t["topic"], "source": "competitor_topic",
            "demand_estimate": _coverage_demand(sites, pages),
            "rationale": f"{sites} competitor{'s feature' if sites != 1 else ' features'} this on {pages} pages; "
                         + (f"{t['our_pages']} of our pages mention{'s' if t['our_pages'] == 1 else ''} it"
                            if t["our_pages"] else "none of our pages features it"),
        })

    places = [loc for loc in analysis["locations"] if loc["gap"] and (region.id == "ontario" or loc["region"] == region.id)]
    for loc in places[:HEURISTIC_LOCATION_LIMIT]:
        dedicated = loc["competitor_dedicated"]
        out.append({
            "keyword": f"prefab cottages {loc['place'].lower()}", "cluster": "location pages", "source": "location_gap",
            "demand_estimate": 4 if dedicated >= 2 else 3,
            "rationale": (f"Competitors have {dedicated} dedicated page{'s' if dedicated != 1 else ''} for {loc['place']}"
                          if dedicated else f"{loc['competitor_domains']} competitors mention {loc['place']}")
                         + "; we have no dedicated page for it",
        })
    for row in out:
        row.update(intent=_guess_intent(row["keyword"]), region=region_id)
    return out


KEYWORD_SYSTEM = (
    "You are a senior SEO strategist for the Canadian prefab and modular housing market. You turn raw "
    "competitive evidence into the search queries real Ontario buyers type. Be concrete and commercially "
    "minded; never invent statistics. Demand estimates are relative judgements, label them as such."
)


def _ai_keywords(run_id: int, analysis: dict, region_id: str, seeds: list[str], project: dict, titles: list[str]) -> tuple[list[dict], dict]:
    region = get_region(region_id)
    gap_topics = [
        {"topic": t["topic"], "competitors": t["competitor_domains"], "pages": t["total_competitor_pages"]}
        for t in analysis["topics"] if t["gap"]
    ][:30]
    covered = [t["topic"] for t in analysis["topics"] if not t["gap"]][:20]
    loc_gaps = [{"place": l["place"], "region": l["region"], "competitor_pages": l["competitor_dedicated"]}
                for l in analysis["locations"] if l["gap"]][:25]
    region_ids = [{"id": r.id, "name": r.name} for r in REGIONS]
    prompt = f"""Business: {project['name']} ({project['our_domain']}), a prefab cottage / modular home builder in Ontario, Canada.
Market focus for this analysis: {region.name} (region id "{region.id}").

Region ids you may use: {json.dumps(region_ids)}

Topics competitors cover that {project['our_domain']} does not (from crawling their sites):
{json.dumps(gap_topics, indent=1)}

Topics {project['our_domain']} already covers: {json.dumps(covered)}

Ontario places competitors target that we have no dedicated page for:
{json.dumps(loc_gaps, indent=1)}

Sample competitor page titles:
{json.dumps(titles[:40], indent=1)}

Seed topics from the business owner: {json.dumps(seeds)}

Produce 35 distinct search queries worth targeting. Mix: product/model queries, pricing and cost queries,
location queries (prefer the focus region{'' if region.id == 'ontario' else ' — at least half should be for ' + region.name}),
comparison queries (e.g. prefab vs stick-built), and informational buyer questions (permits, financing, foundations,
winterizing, delivery). Every keyword must be something a person would actually type into Google. Use lowercase.
Ground each rationale in the evidence above."""
    plan, usage = ai.structured(ai.KeywordPlan, KEYWORD_SYSTEM, prompt, effort="medium")
    valid_regions = {r.id for r in REGIONS}
    out = []
    for k in plan.keywords:
        kw = k.keyword.strip().lower()
        if not kw:
            continue
        source = "location_gap" if places_in(kw) else "ai_expansion"
        out.append({
            "keyword": kw,
            "cluster": k.cluster.strip().lower()[:200],
            "intent": k.intent,
            "demand_estimate": max(1, min(5, k.demand_estimate)),
            "region": k.region_id if k.region_id in valid_regions else region_id,
            "source": source,
            "rationale": k.rationale,
        })
    return out, usage


def stage_discover(run_id: int) -> None:
    settings = get_settings()
    _progress(run_id, "discover", 0)
    with session_scope() as db:
        run = db.get(Run, run_id)
        project = db.get(Project, run.project_id)
        project_info = {"name": project.name, "our_domain": project.our_domain}
        analysis = run.summary["analysis"]
        region_id = run.region
        seeds = [s for s in run.params.get("seed_topics", []) if s.strip()]
        serp_limit = int(run.params.get("serp_keywords", 12))
        _, comp_pages, our_pages, _ = _run_pages(db, run_id)
        titles = [p.title for pages in comp_pages.values() for p in pages if p.title]
        comp_domains = set(comp_pages)
        our_domain = project.our_domain

    usage = {"input_tokens": 0, "output_tokens": 0}
    ideas: list[dict]
    ai_used = False
    if settings.ai_available:
        _log(run_id, "discover", "Claude is expanding competitor gaps into buyer search queries")
        try:
            ideas, u = _ai_keywords(run_id, analysis, region_id, seeds, project_info, titles)
            usage = {k: usage[k] + u[k] for k in usage}
            ai_used = True
        except ai.AIError as exc:
            _log(run_id, "discover", f"AI keyword expansion unavailable ({exc}); using rule-based discovery", "warning")
            ideas = _heuristic_keywords(run_id, analysis, region_id, seeds)
    else:
        _log(run_id, "discover", "No AI credentials: using rule-based keyword discovery", "warning")
        ideas = _heuristic_keywords(run_id, analysis, region_id, seeds)

    # De-duplicate, keep focus-region keywords and generic ones.
    seen: set[str] = set()
    unique = []
    for row in ideas:
        k = re.sub(r"\s+", " ", row["keyword"]).strip()
        if k in seen or len(k) < 4:
            continue
        seen.add(k)
        row["keyword"] = k
        unique.append(row)
    ideas = unique[:45]

    metrics = serp.keyword_metrics([r["keyword"] for r in ideas])
    if metrics:
        _log(run_id, "discover", f"DataForSEO volumes/difficulty loaded for {len(metrics)} keywords")

    with session_scope() as db:
        for row in ideas:
            m = metrics.get(row["keyword"], {})
            db.add(Keyword(
                run_id=run_id, keyword=row["keyword"], cluster=row.get("cluster", ""), intent=row["intent"],
                region=row.get("region", region_id), source=row["source"],
                demand_source="dataforseo" if m.get("volume") is not None else ("ai_estimate" if ai_used else "heuristic"),
                volume=m.get("volume"), difficulty=m.get("difficulty"), demand_estimate=row.get("demand_estimate", 3),
                rationale=row.get("rationale", ""),
            ))
    _log(run_id, "discover", f"{len(ideas)} keyword candidates discovered")
    _progress(run_id, "discover", 0.3)

    # Collect SERPs for the most promising candidates (pre-score without SERP data).
    if settings.serp_provider == "none":
        _log(run_id, "discover", "No SERP provider configured; skipping live SERP collection", "warning")
        _merge_summary(run_id, usage=usage)
        return

    with session_scope() as db:
        kws = db.scalars(select(Keyword).where(Keyword.run_id == run_id)).all()
        pre = []
        for k in kws:
            url, cov = textmine.find_covering_page(k.keyword, our_pages)
            s = KeywordSignals(k.keyword, k.intent, k.region, k.source, k.demand_estimate, k.volume, k.difficulty,
                               region_in_keyword=bool(places_in(k.keyword)), our_coverage=cov, our_best_url=url)
            pre.append((score(s).score, k.id, k.keyword, k.region))
    pre.sort(reverse=True)
    chosen = pre[:serp_limit]
    region = get_region(region_id)
    _log(run_id, "discover", f"Collecting live SERPs for top {len(chosen)} keywords ({settings.serp_provider}, {region.serp_city} ON)")

    done = 0
    failures = 0

    def fetch(item):
        _, kid, keyword, kregion = item
        city = get_region(kregion).serp_city if kregion != "ontario" else region.serp_city
        return kid, keyword, city, serp.collect_serp(keyword, city)

    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = [pool.submit(fetch, item) for item in chosen]
        for fut in futures:
            try:
                kid, keyword, city, (provider, items) = fut.result()
            except serp.SerpProviderError as exc:
                failures += 1
                _log(run_id, "discover", f"SERP collection failed: {exc}", "warning")
                continue
            with session_scope() as db:
                for it in items[:20]:
                    db.add(SerpResult(
                        run_id=run_id, keyword_id=kid, provider=provider, location=f"{city}, ON",
                        position=it.position, url=it.url, domain=it.domain, title=it.title, page_age=it.page_age or "",
                        is_ours=it.domain == our_domain or it.domain.endswith("." + our_domain),
                        is_tracked_competitor=it.domain in comp_domains,
                        result_kind=serp.result_kind(it.domain),
                    ))
                db.get(Keyword, kid).serp_checked = True
            done += 1
            ours = next((it.position for it in items if it.domain == our_domain), None)
            _log(run_id, "discover", f'SERP "{keyword}": {len(items)} results' + (f", we rank #{ours}" if ours else ", we are not listed"))
            _progress(run_id, "discover", 0.3 + 0.7 * (done + failures) / max(1, len(chosen)))

    _merge_summary(run_id, usage=usage, serp_provider=settings.serp_provider, serp_queries=done)


# --------------------------------------------------------------------------- stage 4: score


def stage_score(run_id: int) -> None:
    _progress(run_id, "score", 0)
    with session_scope() as db:
        _, comp_pages, our_pages, _ = _run_pages(db, run_id)
        db.execute(delete(Opportunity).where(Opportunity.run_id == run_id))
        kws = db.scalars(select(Keyword).where(Keyword.run_id == run_id)).all()
        serps: dict[int, list[SerpResult]] = {}
        for r in db.scalars(select(SerpResult).where(SerpResult.run_id == run_id).order_by(SerpResult.position)):
            serps.setdefault(r.keyword_id, []).append(r)

        for k in kws:
            our_url, cov = textmine.find_covering_page(k.keyword, our_pages)
            covering = []
            for domain, pages in comp_pages.items():
                _, c = textmine.find_covering_page(k.keyword, pages)
                if c >= 0.67:
                    covering.append(domain)
            results = serps.get(k.id, [])
            our_pos = next((r.position for r in results if r.is_ours), None)
            if our_pos is not None:
                our_url = next(r.url for r in results if r.is_ours)
            s = KeywordSignals(
                keyword=k.keyword, intent=k.intent, region=k.region, source=k.source,
                demand_estimate=k.demand_estimate, volume=k.volume, difficulty=k.difficulty,
                region_in_keyword=bool(places_in(k.keyword)), serp_checked=k.serp_checked,
                our_position=our_pos, our_best_url=our_url, our_coverage=cov,
                serp_kinds=[r.result_kind for r in results[:10]],
                tracked_competitors_ranking=sorted({r.domain for r in results[:10] if r.is_tracked_competitor}),
                competitors_covering=covering,
            )
            scored = score(s)
            db.add(Opportunity(
                run_id=run_id, keyword_id=k.id, score=scored.score, breakdown=scored.breakdown,
                gap_type=scored.gap_type, our_best_url=our_url if cov >= 0.67 or our_pos else None,
                our_position=our_pos, competitors_covering=covering, evidence=scored.evidence,
            ))
    _log(run_id, "score", f"{len(kws)} opportunities scored")
    _progress(run_id, "score", 1)


# --------------------------------------------------------------------------- stage 5: recommend


STRATEGY_SYSTEM = (
    "You are the head of organic growth for an Ontario prefab cottage builder. You receive scored keyword "
    "opportunities, live SERP snapshots and a crawl-based comparison against competitors. Decide which pages "
    "to build or improve next and explain why using only the evidence provided. Be specific (name domains, "
    "places, page types), commercially focused, and honest about uncertainty: demand marked 'estimate' is a "
    "relative judgement, not measured volume. Write for a busy business owner."
)


def _opportunity_rows(db, run_id: int, limit: int) -> list[dict]:
    rows = db.execute(
        select(Opportunity, Keyword).join(Keyword, Keyword.id == Opportunity.keyword_id)
        .where(Opportunity.run_id == run_id).order_by(Opportunity.score.desc()).limit(limit)
    ).all()
    serp_top: dict[int, list[str]] = {}
    for r in db.scalars(select(SerpResult).where(SerpResult.run_id == run_id).order_by(SerpResult.position)):
        lst = serp_top.setdefault(r.keyword_id, [])
        if len(lst) < 6:
            lst.append(f"#{r.position} {r.domain} ({r.result_kind})")
    return [
        {
            "keyword": k.keyword, "score": o.score, "gap_type": o.gap_type, "intent": k.intent, "region": k.region,
            "cluster": k.cluster, "demand": k.volume if k.volume is not None else f"estimate {k.demand_estimate}/5",
            "our_position": o.our_position, "our_best_url": o.our_best_url,
            "competitors_covering": o.competitors_covering, "serp_top": serp_top.get(k.id, []),
            "rationale": k.rationale,
            "evidence": o.evidence, "breakdown": {kk: v for kk, v in o.breakdown.items() if kk != "weights"},
        }
        for o, k in rows
    ]


def _rule_recommendations(opps: list[dict], analysis: dict) -> tuple[str, list[dict], list[dict]]:
    recs = []
    for o in opps[:10]:
        place = (places_in(o["keyword"]) or [None])[0]
        page_type = "location" if place else ("pricing" if re.search(r"cost|price", o["keyword"]) else "guide" if o["intent"] == "informational" else "model")
        slug = "/" + re.sub(r"[^a-z0-9]+", "-", o["keyword"]).strip("-")
        # Lead with where the keyword came from (competitor page counts), then the scoring evidence.
        lead = o.get("rationale") or ""
        evidence = [e for e in o["evidence"] if not (e.startswith("No page of ours") and "none of our pages" in lead)]
        recs.append({
            "kind": "improve_page" if o["gap_type"] in ("improve_page", "defend") else "new_page",
            "target_keyword": o["keyword"], "title": o["keyword"].title()[:60], "slug": slug, "page_type": page_type,
            "region_id": o["region"], "secondary_keywords": [], "why": "; ".join(([lead] if lead else []) + evidence),
            "outline": [], "competitors_to_beat": o["competitors_covering"], "aeo_notes": "",
            "priority": "high" if o["score"] >= 70 else "medium", "effort": "medium",
        })
    insights = []
    bench = analysis["benchmarks"]
    ours = bench.get(analysis["our_domain"], {})
    for domain, st in bench.items():
        if domain == analysis["our_domain"] or not st.get("pages"):
            continue
        if st.get("thin_pages", 0) >= max(3, st["pages"] // 3):
            insights.append({"kind": "competitor_weakness", "competitor": domain,
                             "title": f"{domain} relies on thin pages",
                             "detail": f"{st['thin_pages']} of {st['pages']} crawled pages have under 300 words."})
        if st.get("pages_with_faq", 0) == 0:
            insights.append({"kind": "competitor_weakness", "competitor": domain,
                             "title": f"{domain} has no FAQ content",
                             "detail": "No FAQ sections or FAQPage schema found in the crawl — an opening for answer-engine visibility."})
    if ours and ours.get("missing_meta_description"):
        insights.append({"kind": "technical", "competitor": None, "title": "Missing meta descriptions",
                         "detail": f"{ours['missing_meta_description']} of our crawled pages have no meta description."})
    return "Rule-based plan (AI reasoning not configured).", recs, insights


def stage_recommend(run_id: int) -> None:
    settings = get_settings()
    _progress(run_id, "recommend", 0)
    with session_scope() as db:
        run = db.get(Run, run_id)
        project = db.get(Project, run.project_id)
        analysis = run.summary["analysis"]
        region = get_region(run.region)
        opps = _opportunity_rows(db, run_id, 18)
        db.execute(delete(Recommendation).where(Recommendation.run_id == run_id))
        db.execute(delete(Insight).where(Insight.run_id == run_id))

    generated_by = "rules"
    usage = (run.summary or {}).get("usage", {"input_tokens": 0, "output_tokens": 0})
    if settings.ai_available and opps:
        _log(run_id, "recommend", "Claude is turning the scored evidence into a page plan")
        bench = {
            d: {k: v for k, v in s.items() if k in ("pages", "avg_word_count", "thin_pages", "pages_with_faq", "pages_with_schema", "page_types", "missing_meta_description")}
            for d, s in analysis["benchmarks"].items()
        }
        prompt = f"""Our site: {project.our_domain} ({project.name}). Focus market: {region.name}.

SCORED OPPORTUNITIES (highest first; score 0-100 = 0.30 demand + 0.25 gap + 0.20 intent + 0.15 competition + 0.10 regional):
{json.dumps(opps, indent=1)}

CRAWL BENCHMARKS PER DOMAIN:
{json.dumps(bench, indent=1)}

PAGE TYPES (ours vs competitors): {json.dumps(analysis['page_types'][:12])}

LOCATION GAPS: {json.dumps([l for l in analysis['locations'] if l['gap']][:15])}

TOPIC GAPS: {json.dumps([t['topic'] for t in analysis['topics'] if t['gap']][:25])}

Return:
- 10 page recommendations, best first. target_keyword must be copied exactly from the opportunities list. Prefer
  new pages where we have no coverage and improvements where we already rank or have a close page.
- 6-8 insights: concrete competitor weaknesses, quick wins, technical fixes and strategy observations.
- an executive summary."""
        try:
            plan, u = ai.structured(ai.StrategyPlan, STRATEGY_SYSTEM, prompt, effort="high")
            usage = {k: usage.get(k, 0) + u[k] for k in ("input_tokens", "output_tokens")}
            summary_text = plan.executive_summary
            recs = [r.model_dump() for r in plan.recommendations]
            insights = [i.model_dump() for i in plan.insights]
            generated_by = "ai"
        except ai.AIError as exc:
            _log(run_id, "recommend", f"AI recommendations unavailable ({exc}); using rule-based plan", "warning")
            summary_text, recs, insights = _rule_recommendations(opps, analysis)
    else:
        summary_text, recs, insights = _rule_recommendations(opps, analysis)

    score_by_kw = {o["keyword"]: o["score"] for o in opps}
    with session_scope() as db:
        for i, r in enumerate(recs, start=1):
            db.add(Recommendation(
                run_id=run_id, rank=i, kind=r["kind"], title=r["title"], target_keyword=r["target_keyword"],
                secondary_keywords=r.get("secondary_keywords", []), slug=r.get("slug", ""), page_type=r.get("page_type", ""),
                region=r.get("region_id", "ontario"), why=r.get("why", ""), outline=r.get("outline", []),
                competitors_to_beat=r.get("competitors_to_beat", []), aeo_notes=r.get("aeo_notes", ""),
                priority=r.get("priority", "medium"), effort=r.get("effort", "medium"),
                score=score_by_kw.get(r["target_keyword"].lower(), 0.0), generated_by=generated_by,
            ))
        for ins in insights:
            db.add(Insight(run_id=run_id, kind=ins["kind"], title=ins["title"], detail=ins.get("detail", ""), competitor=ins.get("competitor")))
    _merge_summary(run_id, executive_summary=summary_text, recommendations_by=generated_by, usage=usage)
    _log(run_id, "recommend", f"{len(recs)} recommendations and {len(insights)} insights generated ({generated_by})")
    _progress(run_id, "recommend", 1)


# --------------------------------------------------------------------------- stage 6: AEO


def default_aeo_questions(region_id: str) -> list[str]:
    region = get_region(region_id)
    where = "Ontario" if region.id == "ontario" else f"{region.name}, Ontario"
    return [
        f"Who are the best prefab cottage builders in {where}?",
        f"How much does a prefab cottage cost in {where}?",
        "Is a prefab bunkie worth it for an Ontario cottage property?",
        f"Which companies build modular cottages near {region.serp_city}?",
        "Prefab cottage vs traditional build in Ontario: which is better?",
    ]


def stage_aeo(run_id: int) -> None:
    settings = get_settings()
    _progress(run_id, "aeo", 0)
    with session_scope() as db:
        run = db.get(Run, run_id)
        project = db.get(Project, run.project_id)
        if not run.params.get("include_aeo", True):
            _log(run_id, "aeo", "AEO check skipped for this run")
            _progress(run_id, "aeo", 1)
            return
        questions = [q for q in run.params.get("aeo_questions", []) if q.strip()] or default_aeo_questions(run.region)
        city = get_region(run.region).serp_city
        brand = project.name.lower()
        our_domain = project.our_domain
        comp_domains = [normalize_domain(u) for u in run.params.get("competitors", [])]
        project_id = project.id

    if not settings.ai_available:
        _log(run_id, "aeo", "No AI credentials: AEO visibility check skipped", "warning")
        _progress(run_id, "aeo", 1)
        return

    _log(run_id, "aeo", f"Asking {len(questions)} buyer questions to Claude (with live web search)")

    def check(q: str):
        return q, ai.aeo_answer(q, city)

    done = 0
    with ThreadPoolExecutor(max_workers=3) as pool:
        for fut in [pool.submit(check, q) for q in questions]:
            try:
                q, res = fut.result()
            except ai.AIError as exc:
                _log(run_id, "aeo", f"AEO question failed: {exc}", "warning")
                continue
            answer_low = res["answer"].lower()
            cited_domains = list(dict.fromkeys(ai.domain_of(u) for u in res["cited_urls"] + res["source_urls"]))
            mentioned = brand in answer_low or our_domain in answer_low
            cited = any(d == our_domain or d.endswith("." + our_domain) for d in cited_domains)
            comp_hits = sorted({
                d for d in comp_domains
                if d in cited_domains or d.split(".")[0].replace("-", " ") in answer_low or d.split(".")[0] in answer_low
            })
            with session_scope() as db:
                db.add(AeoCheck(
                    project_id=project_id, run_id=run_id, engine="claude", question=q, mentioned=mentioned,
                    cited=cited, cited_domains=cited_domains[:20], competitors_mentioned=comp_hits,
                    answer_excerpt=res["answer"][:2500],
                ))
            done += 1
            _log(run_id, "aeo", f'"{q}" → ' + ("we are mentioned" if mentioned or cited else "we are not mentioned")
                 + (f"; competitors: {', '.join(comp_hits)}" if comp_hits else ""))
            _progress(run_id, "aeo", done / len(questions))
    _progress(run_id, "aeo", 1)


# --------------------------------------------------------------------------- driver


PIPELINE = (
    ("collect", stage_collect),
    ("analyze", stage_analyze),
    ("discover", stage_discover),
    ("score", stage_score),
    ("recommend", stage_recommend),
    ("aeo", stage_aeo),
)


def _final_summary(run_id: int) -> None:
    with session_scope() as db:
        opps = db.scalars(select(Opportunity).where(Opportunity.run_id == run_id)).all()
        aeo = db.scalars(select(AeoCheck).where(AeoCheck.run_id == run_id)).all()
        snaps = db.scalars(select(CrawlSnapshot).where(CrawlSnapshot.run_id == run_id)).all()
        recs = db.scalars(select(Recommendation).where(Recommendation.run_id == run_id)).all()
        run = db.get(Run, run_id)
        run.summary = {
            **(run.summary or {}),
            "counts": {
                "pages_crawled": sum(s.pages_count for s in snaps),
                "competitors": sum(1 for s in snaps if not s.is_ours),
                "keywords": len(opps),
                "high_value_opportunities": sum(1 for o in opps if o.score >= 70),
                "recommendations": len(recs),
                "aeo_questions": len(aeo),
                "aeo_visible": sum(1 for a in aeo if a.mentioned or a.cited),
            },
            "top_score": max((o.score for o in opps), default=0),
        }


def run_pipeline(run_id: int) -> None:
    _update(run_id, status="running", stage="collect", progress=0.0)
    _log(run_id, "collect", "Run started")
    try:
        for name, fn in PIPELINE:
            fn(run_id)
        _final_summary(run_id)
        _update(run_id, status="completed", stage="done", progress=1.0, finished_at=datetime.now(timezone.utc))
        _log(run_id, "done", "Run completed")
    except Exception as exc:  # noqa: BLE001 - surface every failure to the dashboard
        log.exception("run %s failed", run_id)
        _update(run_id, status="failed", error=str(exc), finished_at=datetime.now(timezone.utc))
        _log(run_id, "error", f"Run failed: {exc}", "error")
