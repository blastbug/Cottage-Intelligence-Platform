"""Offline tests for the crawler, content analysis and scoring (no network, no API keys)."""

from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")

from app import textmine  # noqa: E402
from app.crawler import crawl_site, parse_page  # noqa: E402
from app.regions import places_in  # noqa: E402
from app.scoring import KeywordSignals, score  # noqa: E402

HOME = """<html><head><title>Northern Prefab Cottages | Ontario</title>
<meta name="description" content="Prefab cottages built for Ontario winters.">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"NP"}</script>
</head><body><nav><a href="/">Home</a></nav><main>
<h1>Prefab cottages for Ontario</h1>
<h2>Prefab cottage models</h2><p>Our prefab cottage models are built for four season living.</p>
<a href="/models/lakeside-bunkie">Lakeside bunkie</a>
<a href="/prefab-cottages-muskoka">Muskoka</a>
<a href="/private/">Private</a>
<a href="https://other.example.com/x">External</a>
</main></body></html>"""

MODEL = """<html><head><title>Lakeside Bunkie | Prefab bunkie kits</title></head><body><main>
<h1>Lakeside Bunkie</h1><h2>Bunkie pricing</h2><p>Prefab bunkie kits from $29,000. Four season bunkie.</p>
<h2>Frequently asked questions</h2><h3>Do I need a permit?</h3><h3>How is it delivered?</h3><h3>Can it be winterized?</h3>
<img src="a.jpg"><img src="b.jpg" alt="bunkie">
</main></body></html>"""

MUSKOKA = """<html><head><title>Prefab Cottages in Muskoka</title></head><body><main>
<h1>Prefab cottages in Muskoka</h1><p>We deliver prefab cottages across Muskoka, Huntsville and Bracebridge.</p>
</main></body></html>"""


def transport() -> httpx.MockTransport:
    pages = {
        "/": HOME,
        "/models/lakeside-bunkie": MODEL,
        "/prefab-cottages-muskoka": MUSKOKA,
        "/private/": "<html><body>secret</body></html>",
    }

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/robots.txt":
            return httpx.Response(200, text="User-agent: *\nDisallow: /private/\n")
        if path.startswith("/sitemap"):
            return httpx.Response(404)
        if path in pages:
            return httpx.Response(200, text=pages[path], headers={"content-type": "text/html; charset=utf-8"})
        return httpx.Response(404, text="nope", headers={"content-type": "text/html"})

    return httpx.MockTransport(handler)


def test_parse_page_extracts_signals():
    page, links = parse_page("https://np.example.com/models/lakeside-bunkie", 200, MODEL, "np.example.com")
    assert page.title.startswith("Lakeside Bunkie")
    assert page.h1 == "Lakeside Bunkie"
    assert page.page_type == "model"
    assert page.has_faq is True
    assert page.images == 2 and page.images_missing_alt == 1
    assert page.word_count > 10


def test_crawler_respects_robots_and_domain():
    result = asyncio.run(crawl_site("https://np.example.com", max_pages=10, transport=transport()))
    urls = {p.url for p in result.pages}
    assert "https://np.example.com/" in urls
    assert "https://np.example.com/models/lakeside-bunkie" in urls
    assert "https://np.example.com/prefab-cottages-muskoka" in urls
    assert not any("/private" in u for u in urls)
    assert not any("other.example.com" in u for u in urls)
    assert result.blocked_by_robots == 1
    muskoka = next(p for p in result.pages if p.url.endswith("muskoka"))
    assert muskoka.page_type == "location"
    assert "Muskoka" in muskoka.places
    home = next(p for p in result.pages if p.url.endswith("/"))
    assert "Organization" in home.schema_types


def test_blocked_site_is_reported_not_parsed():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(403, text="403 - Forbidden", headers={"content-type": "text/html"})

    result = asyncio.run(crawl_site("https://blocked.example", max_pages=5, transport=httpx.MockTransport(handler)))
    assert result.pages == []
    assert "403" in (result.blocked_reason or "")


def test_boilerplate_removed_and_content_root_chosen():
    from app.crawler import strip_boilerplate

    promo = "<div class='promo'>Black Friday Sale Save 20% on all cabins</div>"
    pages = []
    for i in range(5):
        html = (f"<html><head><title>Cabin {i}</title></head><body>{promo}"
                f"<article><p>Customer review widget</p></article>"
                f"<div><h1>Cabin model {i}</h1><p>{'Spacious four season cabin kit with loft. ' * 20}</p></div></body></html>")
        pages.append(parse_page(f"https://s.example/c{i}", 200, html, "s.example")[0])
    assert pages[0].word_count > 100  # body chosen, not the tiny <article>
    removed = strip_boilerplate(pages)
    assert removed >= 1
    assert all("Black Friday" not in p.text for p in pages)


def test_brand_terms_filtered():
    assert textmine.is_brand_term("bunkie life", "bunkielife.com")
    assert textmine.is_brand_term("summerwood products", "www.summerwood.com")
    assert not textmine.is_brand_term("bunkie kits", "bunkielife.com")


def test_places_word_boundaries():
    assert "Muskoka" in places_in("/prefab-cottages-muskoka")
    assert "London" in places_in("Serving London, Ontario")
    assert "Perth" not in places_in("A perthshire style")


def test_topic_coverage_finds_gaps():
    comp_a = [parse_page("https://a.example/x", 200, MODEL, "a.example")[0]]
    comp_b = [parse_page("https://b.example/y", 200, MODEL.replace("Lakeside", "Forest"), "b.example")[0]]
    ours = [parse_page("https://us.example/", 200, HOME, "us.example")[0]]
    topics = textmine.topic_coverage({"a.example": comp_a, "b.example": comp_b}, ours)
    by_topic = {t.topic: t for t in topics}
    assert any("bunkie" in t for t in by_topic), by_topic.keys()
    bunkie = next(t for k, t in by_topic.items() if "bunkie" in k)
    assert bunkie.competitor_domains == 2
    assert bunkie.our_pages == 0


def test_find_covering_page():
    pages = [parse_page("https://us.example/prefab-cottages-muskoka", 200, MUSKOKA, "us.example")[0]]
    url, cov = textmine.find_covering_page("prefab cottages muskoka", pages)
    assert url and cov == 1.0


def test_scoring_prefers_uncovered_commercial_local():
    base = dict(keyword="prefab cottages muskoka", intent="local", region="muskoka", source="location_gap",
                demand_estimate=4, region_in_keyword=True, serp_checked=True,
                serp_kinds=["directory", "site", "forum", "site", "site", "site", "site", "site", "site", "site"])
    gap = score(KeywordSignals(**base))
    ranking = score(KeywordSignals(**{**base, "our_position": 2, "our_coverage": 1.0}))
    assert gap.score > ranking.score
    assert gap.gap_type == "location_gap"
    assert ranking.gap_type == "defend"
    assert set(gap.breakdown) >= {"demand", "gap", "intent", "competition", "regional"}
    assert 0 <= gap.score <= 100


def test_scoring_uses_volume_when_available():
    s = KeywordSignals(keyword="prefab cottage ontario", intent="commercial", region="ontario", source="seed", volume=1000)
    out = score(s)
    assert out.breakdown["demand_basis"] == "volume"
    assert abs(out.breakdown["demand"] - 75.0) < 0.1
