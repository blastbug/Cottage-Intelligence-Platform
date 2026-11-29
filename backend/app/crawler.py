"""Polite, sitemap-first website crawler that extracts the SEO signals the analysis needs.

Respects robots.txt, stays on one domain, caps page count, and throttles requests.
For JavaScript-rendered sites a Playwright fetcher can be plugged in via `fetch_html`.
"""

from __future__ import annotations

import asyncio
import gzip
import hashlib
import json
import logging
import re
from dataclasses import asdict, dataclass, field
from typing import Awaitable, Callable
from urllib.parse import urldefrag, urljoin, urlparse
from urllib.robotparser import RobotFileParser

import httpx
from bs4 import BeautifulSoup, CData, NavigableString

from .config import get_settings
from .regions import places_in

log = logging.getLogger(__name__)

SKIP_EXT = re.compile(
    r"\.(jpg|jpeg|png|gif|webp|svg|ico|pdf|zip|rar|mp4|mov|avi|mp3|wav|css|js|json|xml|txt|docx?|xlsx?|pptx?|woff2?|ttf|eot)$",
    re.I,
)
SKIP_PATH = re.compile(
    r"/(wp-admin|wp-json|wp-login|cart|checkout|my-account|account|login|signin|register|feed|tag|author|"
    r"search|privacy|terms|cookie|sitemap)(/|$)|[?&](replytocom|share|add-to-cart|s)=",
    re.I,
)

PAGE_TYPE_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("blog", re.compile(r"/(blog|news|articles?|insights|resources|guides?|stories)(/|$)", re.I)),
    ("faq", re.compile(r"/(faqs?|questions)(/|$)", re.I)),
    ("pricing", re.compile(r"(pric(e|ing)|cost|quote|financ)", re.I)),
    ("model", re.compile(r"/(models?|homes?|cottages?|cabins?|bunkies?|plans?|floor-?plans?|designs?|collections?|products?|series|kits?)(/|-|$)", re.I)),
    ("process", re.compile(r"(how-it-works|process|steps|build-process|our-process|delivery|installation)", re.I)),
    ("gallery", re.compile(r"(gallery|portfolio|projects|case-stud)", re.I)),
    ("about", re.compile(r"/(about|team|story|who-we-are|company)(/|-|$)", re.I)),
    ("contact", re.compile(r"/(contact|book|appointment|visit)(/|-|$)", re.I)),
)


@dataclass
class PageData:
    url: str
    status_code: int
    title: str = ""
    meta_description: str = ""
    h1: str = ""
    headings: list[dict] = field(default_factory=list)  # [{"level": 2, "text": "..."}]
    word_count: int = 0
    page_type: str = "other"
    schema_types: list[str] = field(default_factory=list)
    has_faq: bool = False
    places: list[str] = field(default_factory=list)
    internal_links: int = 0
    images: int = 0
    images_missing_alt: int = 0
    content_hash: str = ""
    text: str = ""
    # Transient: text fragments in document order, used for cross-page boilerplate removal.
    segments: list[str] = field(default_factory=list, repr=False)
    # Transient: for each fragment, whether it starts a new block (paragraph, heading, list item...).
    breaks: list[bool] = field(default_factory=list, repr=False)

    def to_dict(self) -> dict:
        d = asdict(self)
        d.pop("segments", None)
        d.pop("breaks", None)
        return d


@dataclass
class CrawlResult:
    domain: str
    start_url: str
    pages: list[PageData]
    sitemap_urls_found: int
    blocked_by_robots: int
    errors: list[str]
    blocked_reason: str | None = None
    boilerplate_fragments: int = 0


def normalize_domain(url_or_domain: str) -> str:
    raw = url_or_domain.strip()
    if "://" not in raw:
        raw = "https://" + raw
    host = (urlparse(raw).hostname or "").lower()
    return host.removeprefix("www.")


def start_url_for(url_or_domain: str) -> str:
    raw = url_or_domain.strip()
    if "://" not in raw:
        raw = "https://" + raw
    p = urlparse(raw)
    return f"{p.scheme}://{p.netloc}{p.path or '/'}"


def _same_site(url: str, domain: str) -> bool:
    host = (urlparse(url).hostname or "").lower().removeprefix("www.")
    return host == domain


def _clean_url(url: str) -> str:
    url, _ = urldefrag(url)
    p = urlparse(url)
    path = re.sub(r"/{2,}", "/", p.path or "/")
    query = "&".join(q for q in p.query.split("&") if q and not q.lower().startswith(("utm_", "fbclid", "gclid")))
    return f"{p.scheme}://{p.netloc}{path}" + (f"?{query}" if query else "")


def classify_page(url: str, title: str, is_home: bool) -> str:
    if is_home:
        return "home"
    path = urlparse(url).path.lower()
    if places_in(path.replace("/", " ").replace("-", " ")):
        return "location"
    for page_type, rx in PAGE_TYPE_RULES:
        if rx.search(path):
            return page_type
    low_title = title.lower()
    if "faq" in low_title or "frequently asked" in low_title:
        return "faq"
    return "other"


def _schema_types(soup: BeautifulSoup) -> list[str]:
    types: set[str] = set()
    for tag in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(tag.string or "")
        except (json.JSONDecodeError, TypeError):
            continue
        stack = [data]
        while stack:
            node = stack.pop()
            if isinstance(node, list):
                stack.extend(node)
            elif isinstance(node, dict):
                t = node.get("@type")
                if isinstance(t, str):
                    types.add(t)
                elif isinstance(t, list):
                    types.update(x for x in t if isinstance(x, str))
                stack.extend(v for v in node.values() if isinstance(v, (dict, list)))
    for tag in soup.find_all(attrs={"itemtype": True}):
        types.add(str(tag["itemtype"]).rstrip("/").rsplit("/", 1)[-1])
    return sorted(types)


# Text inside one of these is its own run of words. Inline tags (b, a, span, em) are not listed,
# so "our <b>bunkie</b> kits" stays one phrase while two list items or headings do not merge.
BLOCK_TAGS = frozenset(
    "address article aside blockquote button caption dd details dialog div dl dt fieldset figcaption figure "
    "footer form h1 h2 h3 h4 h5 h6 header label legend li main nav ol option p pre section select summary "
    "table tbody td tfoot th thead tr ul".split()
)


def _block_text(segments: list[str], breaks: list[bool]) -> str:
    """Join text fragments: a line break where a new block starts, a space inside a block."""
    if len(breaks) != len(segments):
        return " ".join(segments)
    out: list[str] = []
    for s, new_block in zip(segments, breaks):
        if out:
            out.append("\n" if new_block else " ")
        out.append(s)
    return "".join(out)


def parse_page(url: str, status: int, html: str, domain: str, is_home: bool = False) -> tuple[PageData, list[str]]:
    """Extract SEO signals + outgoing same-site links from an HTML document."""
    soup = BeautifulSoup(html, "lxml")

    links: list[str] = []
    for a in soup.find_all("a", href=True):
        href = str(a["href"]).strip()
        if href.startswith(("mailto:", "tel:", "javascript:", "#")):
            continue
        absolute = _clean_url(urljoin(url, href))
        if absolute.startswith("http") and _same_site(absolute, domain):
            links.append(absolute)

    title = (soup.title.get_text(" ", strip=True) if soup.title else "")[:500]
    meta = soup.find("meta", attrs={"name": re.compile("^description$", re.I)})
    meta_desc = (meta.get("content") or "").strip()[:1000] if meta else ""
    schema = _schema_types(soup)

    for tag in soup(["script", "style", "noscript", "svg", "iframe", "template"]):
        tag.decompose()
    # Remove site chrome. Forms are kept: shop/product pages often wrap their whole content in one.
    for tag in soup.select(
        "header, footer, nav, aside, [role=navigation], [role=banner], [role=contentinfo], "
        ".cookie, #cookie-notice, .cookie-notice, #cookie-law-info-bar, .announcement-bar"
    ):
        tag.decompose()

    body = soup.body or soup
    body_words = len(body.get_text(" ", strip=True).split())
    # Use <main> only when it really holds the content (some themes leave it nearly empty).
    main = soup.find("main")
    root = main if main is not None and len(main.get_text(" ", strip=True).split()) >= 0.5 * body_words else body

    headings = [
        {"level": int(h.name[1]), "text": h.get_text(" ", strip=True)[:300]}
        for h in root.find_all(["h1", "h2", "h3"])
        if h.get_text(strip=True)
    ]
    h1 = next((h["text"] for h in headings if h["level"] == 1), "")

    # Text fragments in document order, each flagged when it starts a new block element.
    segments: list[str] = []
    breaks: list[bool] = []
    last_block = None
    for node in root.descendants:
        if type(node) not in (NavigableString, CData):  # skips comments and doctype
            continue
        fragment = re.sub(r"\s+", " ", node).strip()
        if not fragment:
            continue
        block = next((p for p in node.parents if p is root or p.name in BLOCK_TAGS), root)
        segments.append(fragment)
        breaks.append(block is not last_block)
        last_block = block
    text = " ".join(segments)  # word count and change fingerprint use this form
    words = text.split()

    imgs = soup.find_all("img")
    heading_text = " ".join(h["text"] for h in headings).lower()
    has_faq = (
        "FAQPage" in schema
        or "faq" in heading_text
        or "frequently asked" in heading_text
        or sum(1 for h in headings if h["text"].strip().endswith("?")) >= 3
    )

    page = PageData(
        url=url,
        status_code=status,
        title=title,
        meta_description=meta_desc,
        h1=h1,
        headings=headings[:80],
        word_count=len(words),
        page_type=classify_page(url, title, is_home),
        schema_types=schema,
        has_faq=has_faq,
        places=sorted(set(places_in(f"{urlparse(url).path} {title} {h1} {heading_text} {text[:20000]}"))),
        internal_links=len(set(links)),
        images=len(imgs),
        images_missing_alt=sum(1 for i in imgs if not (i.get("alt") or "").strip()),
        content_hash=hashlib.sha256(text.encode("utf-8", "ignore")).hexdigest(),
        text=_block_text(segments, breaks)[:12000],
        segments=segments,
        breaks=breaks,
    )
    return page, links


def strip_boilerplate(pages: list[PageData], min_share: float = 0.6) -> int:
    """Drop text fragments repeated on most pages of a site (banners, promos, menus, footers).

    Returns the number of boilerplate fragments found. Mutates the pages in place.
    """
    if len(pages) < 4:
        return 0
    presence: dict[str, int] = {}
    for p in pages:
        for s in set(p.segments):
            if len(s.split()) >= 2:
                presence[s] = presence.get(s, 0) + 1
    threshold = max(3, int(len(pages) * min_share + 0.999))
    boiler = {s for s, n in presence.items() if n >= threshold}
    if not boiler:
        return 0
    for p in pages:
        breaks = p.breaks if len(p.breaks) == len(p.segments) else [False] * len(p.segments)
        kept: list[str] = []
        kept_breaks: list[bool] = []
        removed_before = False
        for s, new_block in zip(p.segments, breaks):
            if s in boiler:
                removed_before = True  # removed text separates its neighbours
                continue
            kept.append(s)
            kept_breaks.append(new_block or removed_before)
            removed_before = False
        text = " ".join(kept)
        p.segments, p.breaks = kept, kept_breaks
        p.text = _block_text(kept, kept_breaks)[:12000]
        p.word_count = len(text.split())
        p.headings = [h for h in p.headings if h["text"] not in boiler]
        p.content_hash = hashlib.sha256(text.encode("utf-8", "ignore")).hexdigest()
    return len(boiler)


FetchFn = Callable[[httpx.AsyncClient, str], Awaitable[tuple[int, str, str]]]


async def fetch_html(client: httpx.AsyncClient, url: str) -> tuple[int, str, str]:
    """Return (status, final_url, html). Non-HTML responses come back with empty html."""
    resp = await client.get(url)
    ctype = resp.headers.get("content-type", "")
    if "html" not in ctype:
        return resp.status_code, str(resp.url), ""
    return resp.status_code, str(resp.url), resp.text


async def _load_robots(client: httpx.AsyncClient, base: str) -> tuple[RobotFileParser, list[str]]:
    rp = RobotFileParser()
    sitemaps: list[str] = []
    try:
        resp = await client.get(urljoin(base, "/robots.txt"))
        lines = resp.text.splitlines() if resp.status_code == 200 else []
    except httpx.HTTPError:
        lines = []
    rp.parse(lines)
    for line in lines:
        if line.lower().startswith("sitemap:"):
            sitemaps.append(line.split(":", 1)[1].strip())
    return rp, sitemaps


async def _sitemap_urls(client: httpx.AsyncClient, base: str, declared: list[str], domain: str, limit: int) -> list[str]:
    queue = list(declared) or [urljoin(base, "/sitemap.xml"), urljoin(base, "/sitemap_index.xml")]
    seen_maps: set[str] = set()
    urls: list[str] = []
    while queue and len(seen_maps) < 25 and len(urls) < limit * 5:
        sm = queue.pop(0)
        if sm in seen_maps:
            continue
        seen_maps.add(sm)
        try:
            resp = await client.get(sm)
        except httpx.HTTPError:
            continue
        if resp.status_code != 200:
            continue
        body = resp.content
        if sm.endswith(".gz"):
            try:
                body = gzip.decompress(body)
            except OSError:
                continue
        soup = BeautifulSoup(body, "xml")
        if soup.find("sitemapindex"):
            # Prefer page/post sitemaps over media/taxonomy sitemaps.
            locs = [loc.get_text(strip=True) for loc in soup.find_all("loc")]
            locs.sort(key=lambda u: (("image" in u) or ("tag" in u) or ("author" in u), u))
            queue.extend(locs)
        else:
            for loc in soup.find_all("loc"):
                u = _clean_url(loc.get_text(strip=True))
                if _same_site(u, domain):
                    urls.append(u)
    return list(dict.fromkeys(urls))


def _url_priority(url: str) -> tuple[int, int]:
    """Crawl commercially important, shallow pages first."""
    path = urlparse(url).path.lower()
    depth = path.strip("/").count("/")
    important = re.search(r"(model|cottage|cabin|bunkie|home|plan|price|cost|faq|location|process|how|financ|custom)", path)
    return (0 if important else 1, depth)


async def crawl_site(
    url_or_domain: str,
    max_pages: int = 40,
    progress: Callable[[str], None] | None = None,
    fetch: FetchFn = fetch_html,
    transport: httpx.AsyncBaseTransport | None = None,
) -> CrawlResult:
    settings = get_settings()
    domain = normalize_domain(url_or_domain)
    start = start_url_for(url_or_domain)
    say = progress or (lambda _m: None)

    pages: list[PageData] = []
    errors: list[str] = []
    blocked = 0
    seen: set[str] = set()

    async with httpx.AsyncClient(
        headers={"User-Agent": settings.crawler_user_agent, "Accept": "text/html,application/xhtml+xml"},
        timeout=settings.crawler_timeout_seconds,
        follow_redirects=True,
        transport=transport,
    ) as client:
        # Resolve the canonical origin (handles http->https and www redirects).
        try:
            status, final_url, home_html = await fetch(client, start)
        except httpx.HTTPError as exc:
            return CrawlResult(domain, start, [], 0, 0, [f"{start}: {exc.__class__.__name__}"],
                               blocked_reason=f"Site unreachable ({exc.__class__.__name__})")
        if status in (401, 403, 429, 503):
            # The site refuses automated access. Respect it rather than disguising the crawler.
            return CrawlResult(domain, start, [], 0, 0, [f"{start}: HTTP {status}"],
                               blocked_reason=f"Site blocks automated crawlers (HTTP {status})")
        if status >= 400:
            home_html = ""
        origin = f"{urlparse(final_url).scheme}://{urlparse(final_url).netloc}"
        domain = normalize_domain(final_url) or domain

        robots, declared_maps = await _load_robots(client, origin)
        sitemap = await _sitemap_urls(client, origin, declared_maps, domain, max_pages)
        say(f"{domain}: robots.txt loaded, {len(sitemap)} URLs in sitemap")

        frontier: list[str] = []
        if home_html:
            page, links = parse_page(_clean_url(final_url), status, home_html, domain, is_home=True)
            pages.append(page)
            seen.add(_clean_url(final_url))
            frontier.extend(links)
        frontier = sorted(dict.fromkeys(sitemap + frontier), key=_url_priority)

        sem = asyncio.Semaphore(settings.crawler_concurrency)

        async def visit(u: str) -> tuple[PageData | None, list[str]]:
            async with sem:
                await asyncio.sleep(settings.crawler_delay_seconds)
                try:
                    st, final, html = await fetch(client, u)
                except httpx.HTTPError as exc:
                    errors.append(f"{u}: {exc.__class__.__name__}")
                    return None, []
                if not html or st >= 400 or not _same_site(final, domain):
                    return None, []
                return parse_page(_clean_url(final), st, html, domain)

        while frontier and len(pages) < max_pages:
            batch: list[str] = []
            while frontier and len(batch) < settings.crawler_concurrency * 2:
                u = frontier.pop(0)
                if u in seen or SKIP_EXT.search(urlparse(u).path) or SKIP_PATH.search(u):
                    continue
                seen.add(u)
                if not robots.can_fetch(settings.crawler_user_agent, u):
                    blocked += 1
                    continue
                batch.append(u)
            if not batch:
                continue
            for page, links in await asyncio.gather(*(visit(u) for u in batch)):
                if page and len(pages) < max_pages and page.url not in {p.url for p in pages}:
                    pages.append(page)
                    seen.add(page.url)
                for link in links:
                    if link not in seen:
                        frontier.append(link)
            frontier = sorted(dict.fromkeys(frontier), key=_url_priority)
            say(f"{domain}: {len(pages)}/{max_pages} pages crawled")

    boiler = strip_boilerplate(pages)
    reason = None if pages else ("No HTML pages could be fetched" if not errors else f"Fetch errors ({len(errors)})")
    return CrawlResult(domain, start, pages, len(sitemap), blocked, errors[:50], reason, boiler)


def snapshot_stats(pages: list[PageData]) -> dict:
    n = len(pages) or 1
    types: dict[str, int] = {}
    for p in pages:
        types[p.page_type] = types.get(p.page_type, 0) + 1
    schema: dict[str, int] = {}
    for p in pages:
        for t in p.schema_types:
            schema[t] = schema.get(t, 0) + 1
    places: dict[str, int] = {}
    for p in pages:
        for pl in p.places:
            places[pl] = places.get(pl, 0) + 1
    return {
        "pages": len(pages),
        "avg_word_count": round(sum(p.word_count for p in pages) / n),
        "median_word_count": sorted(p.word_count for p in pages)[len(pages) // 2] if pages else 0,
        "thin_pages": sum(1 for p in pages if p.word_count < 300),
        "pages_with_faq": sum(1 for p in pages if p.has_faq),
        "pages_with_schema": sum(1 for p in pages if p.schema_types),
        "missing_meta_description": sum(1 for p in pages if not p.meta_description),
        "missing_h1": sum(1 for p in pages if not p.h1),
        "images_missing_alt_pct": round(
            100 * sum(p.images_missing_alt for p in pages) / max(1, sum(p.images for p in pages))
        ),
        "page_types": dict(sorted(types.items(), key=lambda kv: -kv[1])),
        "schema_types": dict(sorted(schema.items(), key=lambda kv: -kv[1])[:15]),
        "places": dict(sorted(places.items(), key=lambda kv: -kv[1])[:40]),
    }
