"""End-to-end pipeline run against mock websites, with AI and SERP providers disabled."""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
_tmp = tempfile.mkdtemp()
os.environ["DATABASE_URL"] = f"sqlite:///{Path(_tmp, 'test.db').as_posix()}"
os.environ["AI_ENABLED"] = "false"
os.environ["DATAFORSEO_LOGIN"] = ""
os.environ["CRAWLER_DELAY_SECONDS"] = "0"

from app import crawler, pipeline  # noqa: E402
from app.db import init_db, session_scope  # noqa: E402
from app.models import Opportunity, Project, Recommendation, Run  # noqa: E402

SITES = {
    "us.example": {
        "/": "<html><head><title>My Own Cottage</title></head><body><main><h1>Prefab cottages Ontario</h1>"
             "<p>Prefab cottages built in Ontario.</p><a href='/models'>Models</a></main></body></html>",
        "/models": "<html><head><title>Cottage models</title></head><body><main><h1>Prefab cottage models</h1>"
                   "<p>Four season prefab cottage models.</p></main></body></html>",
    },
    "rival-a.example": {
        "/": "<html><head><title>Rival A Prefab Homes</title></head><body><main><h1>Modular cottages</h1>"
             "<a href='/prefab-cottages-muskoka'>Muskoka</a><a href='/bunkie-kits'>Bunkies</a>"
             "<a href='/prefab-cottage-cost'>Cost</a></main></body></html>",
        "/prefab-cottages-muskoka": "<html><head><title>Prefab Cottages Muskoka</title></head><body><main>"
             "<h1>Prefab cottages in Muskoka</h1><h2>Bunkie kits Muskoka</h2><p>Huntsville and Bracebridge delivery. "
             "Bunkie kits and modular cottages for lake properties.</p></main></body></html>",
        "/bunkie-kits": "<html><head><title>Bunkie kits Ontario</title></head><body><main><h1>Bunkie kits</h1>"
             "<h2>Bunkie kits pricing</h2><p>Bunkie kits for cottage country. Four season bunkie kits.</p></main></body></html>",
        "/prefab-cottage-cost": "<html><head><title>Prefab cottage cost guide</title></head><body><main>"
             "<h1>Prefab cottage cost</h1><h2>Frequently asked questions</h2><p>Bunkie kits and cottage cost.</p></main></body></html>",
    },
    "rival-b.example": {
        "/": "<html><head><title>Rival B Cabins</title></head><body><main><h1>Bunkie kits and cabins</h1>"
             "<a href='/prefab-cottages-kawartha'>Kawartha</a></main></body></html>",
        "/prefab-cottages-kawartha": "<html><head><title>Prefab cottages Kawartha Lakes</title></head><body><main>"
             "<h1>Prefab cottages Kawartha</h1><h2>Bunkie kits Kawartha</h2><p>Peterborough and Bobcaygeon builds. "
             "Bunkie kits.</p></main></body></html>",
    },
}


def mock_transport() -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        site = SITES.get(request.url.host, {})
        if request.url.path == "/robots.txt" or request.url.path.startswith("/sitemap"):
            return httpx.Response(404)
        html = site.get(request.url.path)
        if html is None:
            return httpx.Response(404, text="", headers={"content-type": "text/html"})
        return httpx.Response(200, text=html, headers={"content-type": "text/html"})

    return httpx.MockTransport(handler)


def test_full_pipeline_without_ai(monkeypatch):
    real = crawler.crawl_site

    async def fake_crawl(target, max_pages=40, progress=None):
        return await real(target, max_pages=max_pages, progress=progress, transport=mock_transport())

    monkeypatch.setattr(pipeline, "crawl_site", fake_crawl)
    init_db()
    with session_scope() as db:
        p = Project(name="My Own Cottage", our_domain="us.example")
        db.add(p)
        db.flush()
        run = Run(project_id=p.id, region="ontario",
                  params={"competitors": ["https://rival-a.example/", "https://rival-b.example/"], "max_pages": 10,
                          "serp_keywords": 5, "seed_topics": ["prefab cottage"], "include_aeo": True})
        db.add(run)
        db.flush()
        run_id = run.id

    pipeline.run_pipeline(run_id)

    with session_scope() as db:
        run = db.get(Run, run_id)
        assert run.status == "completed", run.error
        counts = run.summary["counts"]
        assert counts["pages_crawled"] == 2 + 4 + 2
        assert counts["competitors"] == 2
        topics = {t["topic"] for t in run.summary["analysis"]["topics"]}
        assert any("bunkie kits" in t for t in topics), topics
        gaps = [l["place"] for l in run.summary["analysis"]["locations"] if l["gap"]]
        assert "Muskoka" in gaps
        opps = db.query(Opportunity).filter_by(run_id=run_id).all()
        assert opps and all(0 <= o.score <= 100 for o in opps)
        recs = db.query(Recommendation).filter_by(run_id=run_id).all()
        assert recs and all(r.generated_by == "rules" for r in recs)

    # Second run -> history diff is recorded against the first crawl.
    with session_scope() as db:
        run2 = Run(project_id=1, region="kawarthas",
                   params={"competitors": ["https://rival-a.example/"], "max_pages": 10, "serp_keywords": 0,
                           "include_aeo": False})
        db.add(run2)
        db.flush()
        run2_id = run2.id
    pipeline.run_pipeline(run2_id)
    with session_scope() as db:
        from app.models import CrawlSnapshot

        snap = db.query(CrawlSnapshot).filter_by(run_id=run2_id, domain="rival-a.example").one()
        assert snap.diff is not None
        assert snap.diff["new_count"] == 0 and snap.diff["removed_count"] == 0
        assert snap.diff["previous_at"].endswith("+00:00")

    # Dashboard overview is computed from the stored runs: both runs in the trend, no SERP/AEO data invented.
    from app import overview

    with session_scope() as db:
        data = overview.build(db, days=30)
    assert [m["run_id"] for m in data["trend"]] == [run_id, run2_id]
    assert data["latest"]["run_id"] == run2_id
    assert data["latest"]["seo"] is None and data["latest"]["aeo"] is None
    assert data["top_keywords"] and all(k["competition_level"] in ("Low", "Medium", "High") for k in data["top_keywords"])
    assert all(0 <= t["gap_pct"] <= 100 for t in data["content_gaps"])
    ours = [c for c in data["competitors"] if c["is_ours"]]
    assert len(ours) == 1 and ours[0]["domain"] == "us.example"


def test_rule_based_keywords_keep_locations_and_grade_demand():
    def topic(name, ours, pages):
        return {"topic": name, "gap": ours == 0, "our_pages": ours, "competitor_pages": pages,
                "competitor_domains": len(pages), "total_competitor_pages": sum(pages.values())}

    topics = [
        topic("bunkie cabins", 3, {"a.example": 8, "b.example": 4}),  # covered, but competitors do far more
        topic("building permit", 18, {"a.example": 2, "b.example": 1}),  # we already lead here
        *(topic(f"small topic {i}", 0, {"a.example": 3}) for i in range(40)),
    ]
    locations = [{"place": place, "region": "muskoka", "gap": True, "competitor_dedicated": 2, "competitor_domains": 1}
                 for place in ("Muskoka", "Huntsville")]
    ideas = pipeline._heuristic_keywords(0, {"topics": topics, "locations": locations}, "ontario", ["prefab cottages"])
    by_keyword = {row["keyword"]: row for row in ideas}

    assert len(ideas) <= 45  # the keyword budget, so nothing below is cut off later
    assert by_keyword["prefab cottages muskoka"]["source"] == "location_gap"
    assert "prefab cottage ontario" in by_keyword and "bunkie cost ontario" in by_keyword
    assert by_keyword["bunkie cabins"]["demand_estimate"] == 5
    assert by_keyword["bunkie cabins"]["rationale"] == "2 competitors feature this on 12 pages; 3 of our pages mention it"
    assert by_keyword["small topic 0"]["rationale"] == "1 competitor features this on 3 pages; none of our pages features it"
    assert "building permit" not in by_keyword
    assert by_keyword["small topic 0"]["demand_estimate"] == 2
    assert len({row["demand_estimate"] for row in ideas}) >= 3  # no longer one flat estimate
    assert all(row["intent"] and row["region"] == "ontario" for row in ideas)
