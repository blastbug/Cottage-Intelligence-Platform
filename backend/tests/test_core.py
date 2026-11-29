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


def test_cost_query_matches_a_prices_page():
    pages = [parse_page("https://us.example/prefab-bunkie-muskoka", 200,
                        "<html><head><title>Prefab Bunkie Muskoka: Kits, Permits &amp; Prices</title></head>"
                        "<body><main><h1>Prefab bunkie guide</h1></main></body></html>", "us.example")[0]]
    assert textmine.find_covering_page("bunkie cost", pages)[1] == 1.0
    assert textmine.find_covering_page("bunkie cost ontario", pages)[1] < 0.67  # no Ontario-wide page yet


def _page(domain: str, path: str, title: str, body: str):
    html = f"<html><head><title>{title}</title></head><body><main>{body}</main></body></html>"
    return parse_page(f"https://{domain}{path}", 200, html, domain)[0]


# The same block on every product page of one site, like a real shop's product template.
SHOP_TEMPLATE = (
    "<h2>Interior Cedar Siding and Framing</h2>"
    "<p>Every kit ships with interior cedar siding and framing lumber cut to length for a clean finish.</p>"
    "<h2>Let's Connect</h2><p>Talk to our design team about your project and delivery dates today.</p>"
)
SHOP_MODELS = ["Kepler Ridge", "Mini Oban", "Sonoma Peak", "Telluride Point", "Cheyenne Trail", "Windsor Court"]


def _shop_pages():
    """A competitor with six templated product pages plus three pages about its 'Glen Echo' model."""
    pages = [
        _page("timberworks.example", f"/cabins/{m.lower().replace(' ', '-')}", f"{m} | Timber Works",
              f"<h1>{m}</h1><p>The {m} is our most flexible Timber Works kit. Many owners order it as a guest cabin.</p>"
              f"<h2>The {m} as a bathroom bunkie</h2><p>Add plumbing and it becomes a bathroom bunkie. "
              f"A bathroom bunkie needs a permit in most townships.</p>" + SHOP_TEMPLATE)
        for m in SHOP_MODELS
    ]
    for i, (path, title, lead) in enumerate([
        ("/cabins/glen-echo", "Glen Echo", "Meet the Glen Echo"),
        ("/gallery/glen-echo", "Glen Echo photo gallery", "Photos of the Glen Echo"),
        ("/blog/building-glen-echo", "Building the Glen Echo", "How we build the Glen Echo"),
    ]):
        pages.append(_page("timberworks.example", path, f"{title} | Timber Works",
                           f"<h1>{title}</h1><h2>{lead}</h2><p>Owners love the Glen Echo. Story number {i} about the Glen Echo "
                           f"and its porch, told by a different family each time.</p>"))
    return pages


def test_templates_and_model_names_are_not_topics():
    rival = [_page("lakeside.example", "/bunkies/bathroom", "Bathroom bunkie kits",
                   "<h1>Bathroom bunkie kits</h1><p>A bathroom bunkie adds a washroom by the lake.</p>")]
    ours = [_page("us.example", "/", "Prefab cottages Ontario", "<h1>Prefab cottages</h1><p>Built for four seasons.</p>")]
    topics = {t.topic: t for t in textmine.topic_coverage({"timberworks.example": _shop_pages(), "lakeside.example": rival}, ours)}
    joined = " | ".join(topics)

    # A real topic: named in headings on several pages and written as ordinary lowercase words.
    assert "bathroom bunkie" in topics, joined
    assert topics["bathroom bunkie"].competitor_domains == 2
    assert topics["bathroom bunkie"].competitor_pages["timberworks.example"] == 6
    # Product-template sections and call-to-action blocks repeated across one site.
    assert "cedar siding" not in joined and "siding and framing" not in joined, joined
    assert "connect" not in joined, joined
    # The site's own model name: on three pages, but only ever capitalised.
    assert "glen echo" not in joined, joined
    # Leftovers of the brand name ("Timber Works kit").
    assert "works kit" not in joined, joined


def test_template_block_counts_on_one_page_only():
    pages = textmine._distinct_pages(_shop_pages())
    profile = textmine.site_profile("timberworks.example", pages)
    assert "interior cedar siding and framing" in profile.template_headings
    assert profile.brand_rx is not None and profile.brand_rx.search("a timber works kit")
    featuring = [p for p in pages if textmine.page_terms(p, profile).get("cedar siding", 0) > 0]
    assert len(featuring) == 1  # the unfiltered count is 6
    assert sum(1 for p in pages if textmine.page_terms(p).get("cedar siding", 0) > 0) == 6
    # brand fragments disappear once the brand name is removed
    assert textmine.page_terms(pages[0]).get("works kit", 0) > 0
    assert textmine.page_terms(pages[0], profile).get("works kit", 0) == 0


def test_model_named_after_a_town_is_not_a_location():
    model = _page("shop.example", "/products/home-studios/windsor", "Windsor: Luxury Garden Studio",
                  "<h1>Windsor</h1><p>The Windsor offers high-end style. Windsor Home Studios ship flat. "
                  "Common in Windsor studios are gable roofs.</p>")
    local = _page("shop.example", "/prefab-cottages-windsor", "Prefab cottages Windsor",
                  "<h1>Prefab cottages in Windsor, Ontario</h1><p>We deliver across the Windsor area.</p>")
    assert "Windsor" in model.places and not textmine.used_as_place("Windsor", model)
    assert textmine.used_as_place("Windsor", local)

    assert not any(r["place"] == "Windsor" for r in textmine.location_coverage({"shop.example": [model]}, []))
    windsor = next(r for r in textmine.location_coverage({"shop.example": [model, local]}, []) if r["place"] == "Windsor")
    assert windsor["competitors"] == {"shop.example": 1} and windsor["competitor_dedicated"] == 1 and windsor["gap"]
    # our own mention always counts, so we never report a gap for a place we write about
    ours = [_page("us.example", "/windsor", "Windsor", "<h1>Windsor cottages</h1><p>Windsor builds.</p>")]
    windsor = next(r for r in textmine.location_coverage({"shop.example": [local]}, ours) if r["place"] == "Windsor")
    assert windsor["our_dedicated"] == 1 and not windsor["gap"]


def test_block_boundaries_are_kept_in_page_text():
    page = _page("s.example", "/x", "Options", "<h2>Popular upgrades</h2><h2>Enhanced siding package</h2>"
                 "<p>Our <b>bunkie</b> kits ship <a href='/flat'>flat</a>.</p><ul><li>Loft</li><li>Porch</li></ul>")
    lines = page.text.split("\n")
    assert "Popular upgrades" in lines and "Enhanced siding package" in lines
    assert "Our bunkie kits ship flat ." in lines  # inline tags do not split a sentence
    assert "Loft" in lines and "Porch" in lines
    assert page.word_count == len(page.text.split())


def test_phrases_do_not_cross_punctuation_or_headings():
    page = _page("s.example", "/x", "Options", "<h1>Options</h1><h2>Popular upgrades</h2><h2>Enhanced siding package</h2>"
                 "<p>Choose plumbing, insulation. Roof framing is included; plenty of space to work.</p>")
    terms = textmine.page_terms(page)
    assert terms.get("siding package", 0) > 0 and terms.get("roof framing", 0) > 0
    assert "upgrades enhanced" not in terms  # two separate headings
    assert "insulation roof" not in terms  # two separate sentences
    assert "plenty of space" not in terms and "space to work" not in terms  # sentence fragments


def test_plural_and_word_order_variants_are_one_topic():
    assert textmine.topic_key("bunkie cabins") == textmine.topic_key("cabin bunkie") == textmine.topic_key("bunkie cabin")
    assert textmine.topic_key("bunkie with loft") == textmine.topic_key("loft bunkies")
    a = [_page("a.example", "/1", "Bunkie cabins for the lake", "<h1>Bunkie cabins</h1><p>Our bunkie cabins sleep four.</p>"),
         _page("a.example", "/2", "Choosing a bunkie cabin", "<h1>Choosing a bunkie cabin</h1><p>A bunkie cabin is quick to build.</p>")]
    b = [_page("b.example", "/1", "Cabin bunkie range", "<h1>Bunkie cabins in stock</h1><p>Every bunkie cabin ships flat.</p>")]
    topics = textmine.topic_coverage({"a.example": a, "b.example": b}, [])
    matching = [t for t in topics if textmine.topic_key(t.topic) == ("bunkie", "cabin")]
    assert len(matching) == 1 and matching[0].total_competitor_pages == 3 and matching[0].competitor_domains == 2


def test_our_heading_counts_as_coverage():
    a = [_page("a.example", "/1", "Bunkie cabins", "<h1>Bunkie cabins</h1><p>Our bunkie cabins sleep four.</p>")]
    b = [_page("b.example", "/1", "Bunkie cabins Ontario", "<h1>Bunkie cabins</h1><p>Bunkie cabins shipped flat.</p>")]
    without = [_page("us.example", "/", "Prefab cottages", "<h1>Prefab cottages</h1><p>Four season cottages.</p>")]
    with_heading = without + [_page("us.example", "/prefab-cabins", "Prefab cabins", "<h1>Prefab cabins</h1>"
                                    "<h2>How do bunkie kits and builder-built cabins differ?</h2><p>It depends on the lot.</p>")]

    def bunkie_cabins(ours):
        return next(t for t in textmine.topic_coverage({"a.example": a, "b.example": b}, ours)
                    if textmine.topic_key(t.topic) == ("bunkie", "cabin"))

    assert bunkie_cabins(without).our_pages == 0
    assert bunkie_cabins(with_heading).our_pages == 1  # not reported as a gap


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
