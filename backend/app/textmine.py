"""Deterministic content analysis: topic extraction, coverage matrix, location and page-type gaps.

Everything here is traceable to crawled pages, so every gap shown in the dashboard has evidence.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from typing import Iterable, Protocol

from .regions import ALL_PLACES, region_for_place

STOPWORDS = frozenset(
    """
a about above after again against all also am an and any are as at be because been before being below between
both but by can could did do does doing down during each few for from further had has have having he her here
hers herself him himself his how i if in into is it its itself just let me more most my myself no nor not now of
off on once only or other our ours ourselves out over own same she should so some such than that the their theirs
them themselves then there these they this those through to too under until up very was we were what when where
which while who whom why will with would you your yours yourself yourselves us via per get got make made one two
three four five new like well way may might must shall much many every within without across upon around always
never ever etc yes really even still back first last next best great good using use used see view read learn
more click here today call contact us email phone menu home page site website cookie cookies privacy policy terms
copyright rights reserved inc ltd llc skip content close open search toggle navigation share facebook instagram
twitter linkedin youtube pinterest tiktok sign log login subscribe newsletter submit send form required field
loading please thank thanks welcome info information details detail learn more view all list item items
need needs want wants check come often free let's
easy extra cozy perfect popular ideal beautiful stunning amazing plenty real simply truly
video videos watch
""".split()
)
# In a three-word phrase only these joining words are kept: "bunkie with loft", "cabins for sale",
# "cottages in muskoka". Other joiners ("plenty of space", "easy to assemble") are sentence fragments.
PHRASE_JOINERS = frozenset({"with", "for", "in"})

BOILERPLATE_PHRASES = (
    "all rights reserved", "privacy policy", "terms of use", "terms and conditions", "cookie policy",
    "sign up", "subscribe to our newsletter", "contact us today", "get in touch", "read more",
    "frequently asked questions", "shopping cart", "black friday", "cyber monday", "add to cart",
    "free shipping", "schedule a free consultation", "book a consultation", "come back often",
)


def is_brand_term(term: str, domain: str) -> bool:
    """True when a phrase is a site's own name, e.g. 'bunkie life' on bunkielife.com."""
    label = domain.lower().removeprefix("www.").split(".")[0].replace("-", "")
    if len(label) < 4:
        return False
    joined = term.replace(" ", "")
    return joined in label or label in joined or any(tok == label for tok in term.split())

WORD_RX = re.compile(r"[a-z][a-z0-9'’]+")
CASED_WORD_RX = re.compile(r"[A-Za-z][A-Za-z0-9'’]+")
# A phrase never continues across these: sentence punctuation, list and menu separators, spaced dashes.
SEGMENT_RX = re.compile(r"[.!?;:,|/&()\[\]{}<>\"“”«»•·…\n\r\t]+|\s[-–—]+\s|[–—]")
BREAK = " | "  # what removed text is replaced with, so its neighbours are not joined into a phrase

REPEAT_MIN_PAGES = 3  # the same block on this many pages of one site is a page template, not a topic
SHINGLE_WORDS = 6  # length of the word runs compared between pages to find repeated passages


class PageLike(Protocol):
    url: str
    title: str
    h1: str
    headings: list
    text: str


def tokens(text: str) -> list[str]:
    return [w.replace("’", "'").strip("'") for w in WORD_RX.findall(text.lower())]


def segments(text: str) -> list[list[str]]:
    """Word lists, one per phrase-like chunk of text (split at punctuation and separators)."""
    out = []
    for chunk in SEGMENT_RX.split(text.lower().replace("™", "").replace("®", "")):
        words = tokens(chunk)
        if words:
            out.append(words)
    return out


def ngrams(words: list[str], n: int) -> Iterable[str]:
    for i in range(len(words) - n + 1):
        gram = words[i : i + n]
        if gram[0] in STOPWORDS or gram[-1] in STOPWORDS:
            continue
        if sum(1 for w in gram if w in STOPWORDS) > (n - 2):
            continue
        if any(w in STOPWORDS and w not in PHRASE_JOINERS for w in gram[1:-1]):
            continue
        if any(len(w) < 3 and not w.isdigit() for w in (gram[0], gram[-1])):
            continue
        yield " ".join(gram)


def _norm(text: str) -> str:
    return " ".join(text.lower().split())


LINE = "¶"  # stands for a block boundary while body text is handled as a list of words


def _body_words(page: PageLike) -> list[str]:
    return page.text.lower().replace("\n", f" {LINE} ").split()


def _stem(word: str) -> str:
    """Fold simple plurals: kits -> kit, bunkies -> bunkie (glass and bus stay as they are)."""
    return word[:-1] if len(word) > 3 and word.endswith("s") and not word.endswith("ss") else word


def topic_key(term: str) -> tuple[str, ...]:
    """Groups plural and word-order variants: 'bunkie cabins', 'cabin bunkie' and 'bunkie cabin' are one topic."""
    return tuple(sorted({_stem(w) for w in term.split() if w not in STOPWORDS}))


PLACE_WORDS = frozenset(w for place in (*ALL_PLACES, "Ontario", "Canada") for w in WORD_RX.findall(place.lower()))


@dataclass
class SiteProfile:
    """What is site furniture rather than content on one website.

    Product-page templates, repeated call-to-action blocks, the brand name and the site's own model
    names are not topics. Counting them made 'Cedar Siding' (a section on 23 product pages of one
    competitor) look like 23 pages of competitor investment.
    """

    domain: str
    brand_rx: re.Pattern | None = None
    template_headings: dict[str, str] = field(default_factory=dict)  # heading -> url of the page that keeps it
    template_shingles: dict[str, str] = field(default_factory=dict)  # word run -> url of the page that keeps it
    # How often the site writes each phrase in its copy, and how often in lowercase ("a bathroom bunkie").
    # Model names are practically never lowercase ("the Hideaway Bunkie"); that tells the two apart.
    phrase_uses: Counter = field(default_factory=Counter)
    lowercase_uses: Counter = field(default_factory=Counter)

    def is_ordinary_phrase(self, key: tuple) -> bool:
        low = self.lowercase_uses.get(key, 0)
        return low >= 2 and low >= LOWERCASE_MIN_SHARE * self.phrase_uses.get(key, 0)

    def headings(self, page: PageLike) -> list[str]:
        """The page's headings; a heading repeated across the site counts on one page only."""
        out = []
        for h in page.headings or []:
            text = h.get("text", "")
            keeper = self.template_headings.get(_norm(text))
            if keeper is None or keeper == page.url:
                out.append(text)
        return out

    def body(self, page: PageLike) -> str:
        """Body text with passages repeated on other pages of the site removed (kept on one page)."""
        words = _body_words(page)
        masked = [False] * len(words)
        if self.template_shingles:
            k = SHINGLE_WORDS
            for i in range(len(words) - k + 1):
                keeper = self.template_shingles.get(" ".join(words[i : i + k]))
                if keeper is not None and keeper != page.url:
                    masked[i : i + k] = [True] * k
        text = " ".join("|" if m or w == LINE else w for w, m in zip(words, masked))
        repeated = sorted(
            (h for h, keeper in self.template_headings.items() if keeper != page.url and " " in h), key=len, reverse=True
        )
        if repeated:
            text = re.sub("|".join(rf"(?<!\w){re.escape(h)}(?!\w)" for h in repeated), BREAK, text)
        return text


def _phrase_case(pages: list[PageLike]) -> tuple[Counter, Counter]:
    """Per topic key: uses in the body text, and uses written in lowercase (place names may be capitalised)."""
    uses: Counter = Counter()
    lowercase: Counter = Counter()
    for p in pages:
        for chunk in SEGMENT_RX.split(p.text):
            words = CASED_WORD_RX.findall(chunk)
            for n in (2, 3):
                for i in range(len(words) - n + 1):
                    gram = words[i : i + n]
                    content = [w for w in gram if w.lower() not in STOPWORDS]
                    if len(content) < 2 or gram[0].lower() in STOPWORDS or gram[-1].lower() in STOPWORDS:
                        continue
                    key = topic_key(" ".join(w.lower() for w in gram))
                    uses[key] += 1
                    if all(w.islower() or w.lower() in PLACE_WORDS for w in content):
                        lowercase[key] += 1
    return uses, lowercase


def _brand_rx(domain: str, pages: list[PageLike]) -> re.Pattern | None:
    """Matches a multi-word brand name as the site spells it, e.g. 'bunkie life' for bunkielife.com."""
    label = domain.lower().removeprefix("www.").split(".")[0].replace("-", "")
    if len(label) < 6:
        return None
    phrases: set[tuple[str, ...]] = set()
    for p in pages:
        for words in segments(f"{p.title} | {p.h1} | {p.text}"):
            for n in (2, 3, 4):
                for i in range(len(words) - n + 1):
                    if "".join(words[i : i + n]) == label:
                        phrases.add(tuple(words[i : i + n]))
    if not phrases:
        return None
    return re.compile("|".join(r"(?<!\w)" + r"[\s\-]+".join(map(re.escape, ph)) + r"(?!\w)" for ph in phrases))


def site_profile(domain: str, pages: list[PageLike]) -> SiteProfile:
    """Learn a site's templates, brand name and ordinary vocabulary from its crawled pages."""
    uses, lowercase = _phrase_case(pages)
    profile = SiteProfile(domain=domain, brand_rx=_brand_rx(domain, pages), phrase_uses=uses, lowercase_uses=lowercase)
    if len(pages) < 4:  # too few pages to tell a template from a coincidence
        return profile

    heading_pages: dict[str, list[str]] = defaultdict(list)
    shingle_pages: dict[str, list[str]] = defaultdict(list)
    for p in pages:
        for h in {_norm(h.get("text", "")) for h in p.headings or []}:
            if h:
                heading_pages[h].append(p.url)
        words = _body_words(p)
        for s in {" ".join(words[i : i + SHINGLE_WORDS]) for i in range(len(words) - SHINGLE_WORDS + 1)}:
            shingle_pages[s].append(p.url)
    profile.template_headings = {h: urls[0] for h, urls in heading_pages.items() if len(urls) >= REPEAT_MIN_PAGES}
    profile.template_shingles = {s: urls[0] for s, urls in shingle_pages.items() if len(urls) >= REPEAT_MIN_PAGES}
    return profile


def page_terms(page: PageLike, site: SiteProfile | None = None) -> Counter:
    """Weighted 1-3 gram counts. Headings and titles carry more weight than body copy.

    With a site profile, repeated template blocks and the brand name are left out.
    """
    counts: Counter = Counter()
    if site is None:
        headings, body = [h.get("text", "") for h in page.headings or []], page.text
    else:
        headings, body = site.headings(page), site.body(page)
    weighted = [(page.title, 4), (page.h1, 4), *((h, 3) for h in headings), (body, 1)]
    for text, weight in weighted:
        low = text.lower()
        for phrase in BOILERPLATE_PHRASES:
            low = low.replace(phrase, BREAK)
        if site is not None and site.brand_rx is not None:
            low = site.brand_rx.sub(BREAK, low)
        for words in segments(low):
            for n in (2, 3):
                for g in ngrams(words, n):
                    counts[g] += weight
            for w in words:
                if w not in STOPWORDS and len(w) > 3:
                    counts[w] += weight * 0.5
    return counts


@dataclass
class TopicCoverage:
    topic: str
    competitor_pages: dict[str, int]  # domain -> pages mentioning topic prominently
    our_pages: int
    competitor_domains: int
    total_competitor_pages: int
    weight: float
    example_urls: list[str]
    heading_pages: int = 0  # competitor pages that name the topic in their title, H1 or a heading

    def to_dict(self) -> dict:
        return {
            "topic": self.topic,
            "competitor_pages": self.competitor_pages,
            "our_pages": self.our_pages,
            "competitor_domains": self.competitor_domains,
            "total_competitor_pages": self.total_competitor_pages,
            "heading_pages": self.heading_pages,
            "weight": round(self.weight, 1),
            "example_urls": self.example_urls,
            "gap": self.our_pages == 0,
        }


def _dedupe_topics(topics: list[TopicCoverage], limit: int) -> list[TopicCoverage]:
    """Drop topics that are sub-phrases of an already-kept, similarly covered topic."""
    kept: list[TopicCoverage] = []
    for t in topics:
        if any(
            (t.topic in k.topic or k.topic in t.topic) and abs(k.total_competitor_pages - t.total_competitor_pages) <= 1
            for k in kept
        ):
            continue
        kept.append(t)
        if len(kept) >= limit:
            break
    return kept


def _distinct_pages(pages: list[PageLike]) -> list[PageLike]:
    """Collapse templated pages that share a title (galleries, paginated lists, variants)."""
    seen: set[str] = set()
    out = []
    for p in pages:
        key = (p.title or p.url).strip().lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(p)
    return out


COVERED_MIN_WEIGHT = 3  # one heading mention (weight 3-4) or three body mentions
SINGLE_SITE_MIN_PAGES = 3  # a topic only one competitor covers needs this many pages featuring it
LOWERCASE_MIN_SHARE = 0.1  # share of a phrase's uses that must be lowercase for it to count as ordinary words


def _named_in(page: PageLike) -> list[set[str]]:
    """Word stems of each place a page names its subject: title, H1, every heading, and the URL path."""
    path = re.sub(r"^https?://[^/]+", "", page.url).replace("-", " ").replace("/", " ").replace("_", " ")
    spots = [page.title, page.h1, path, *(h.get("text", "") for h in page.headings or [])]
    return [{_stem(w) for w in tokens(s)} for s in spots if s]


def topic_coverage(
    competitor_pages: dict[str, list[PageLike]],
    our_pages: list[PageLike],
    limit: int = 60,
) -> list[TopicCoverage]:
    """Build a topic x domain coverage matrix from what each site emphasises.

    A topic is counted once per page that features it. Template blocks, brand names and a site's
    own model names are left out (see SiteProfile), and plural or word-order variants are merged.
    """
    sites = {domain: _distinct_pages(pages) for domain, pages in competitor_pages.items()}
    profiles = {domain: site_profile(domain, pages) for domain, pages in sites.items()}

    doc_freq: dict[tuple, Counter] = defaultdict(Counter)
    weights: Counter = Counter()
    in_heading: Counter = Counter()
    surface: dict[tuple, Counter] = defaultdict(Counter)
    examples: dict[tuple, list[str]] = defaultdict(list)

    for domain, pages in sites.items():
        profile = profiles[domain]
        for p in pages:
            counts = page_terms(p, profile)
            heads = BREAK.join([p.title, p.h1, *profile.headings(p)]).lower()
            on_page: set[tuple] = set()
            headed: set[tuple] = set()
            for term, _ in counts.most_common(60):
                if " " not in term:  # keep single words out of the matrix; they're too vague
                    continue
                if is_brand_term(term, domain):
                    continue
                key = topic_key(term)
                if len(key) < 2:
                    continue
                surface[key][term] += counts[term]
                weights[key] += counts[term]
                on_page.add(key)
                if term in heads:
                    headed.add(key)
            for key in on_page:
                doc_freq[key][domain] += 1
                if len(examples[key]) < 3:
                    examples[key].append(p.url)
            for key in headed:
                in_heading[key] += 1

    # We cover a topic when one of our pages uses the phrase in a heading or repeatedly in the copy,
    # or names all of its words together in a title, a heading or the URL. This errs towards
    # "covered": telling a client they have no page on something they do cover costs more trust
    # than missing a gap.
    ours: Counter = Counter()
    for p in our_pages:
        by_key: Counter = Counter()
        for term, weight in page_terms(p).items():
            if " " in term:
                by_key[topic_key(term)] += weight
        spots = _named_in(p)
        for key in doc_freq:
            if by_key.get(key, 0) >= COVERED_MIN_WEIGHT or any(spot.issuperset(key) for spot in spots):
                ours[key] += 1

    rows: list[TopicCoverage] = []
    for key, per_domain in doc_freq.items():
        total = sum(per_domain.values())
        if total < 2:
            continue
        # A phrase no page names in its title or a heading is prose, not a topic.
        if in_heading[key] == 0:
            continue
        # Seen on one site only: ask for more evidence, and for the phrase to be used as ordinary
        # words there (a site's model names are always capitalised).
        if len(per_domain) < 2:
            (domain,) = per_domain
            if total < SINGLE_SITE_MIN_PAGES or in_heading[key] < 2 or not profiles[domain].is_ordinary_phrase(key):
                continue
        rows.append(
            TopicCoverage(
                topic=surface[key].most_common(1)[0][0],
                competitor_pages=dict(per_domain),
                our_pages=ours.get(key, 0),
                competitor_domains=len(per_domain),
                total_competitor_pages=total,
                weight=weights[key] / max(1, total),
                example_urls=examples[key],
                heading_pages=in_heading[key],
            )
        )
    rows.sort(key=lambda r: (r.competitor_domains, r.total_competitor_pages, r.weight), reverse=True)
    return _dedupe_topics(rows, limit)


_PLACE_USE_RX: dict[str, re.Pattern] = {}


def used_as_place(place: str, page: PageLike) -> bool:
    """True when a page uses a place name as a place: 'in Windsor', 'Windsor, Ontario', 'Windsor area'.

    Shops name products after towns ('the Windsor offers high-end style', 'Bala Bunkie'); those
    mentions say nothing about the markets a competitor targets.
    """
    rx = _PLACE_USE_RX.get(place)
    if rx is None:
        name = r"\s+".join(map(re.escape, place.split()))
        the = r"(?:the\s+)?" if place.lower().endswith("s") else ""  # "in the Kawarthas"
        # "common in Windsor studios" is still the product: a product noun right after the name rules it out
        product = r"(?!\s+(?:home\s+|garden\s+)?(?:studio|cabin|shed|bunkie|model|series|collection|kit|design|garage|gazebo|cabana|style|line|range)s?\b)"
        rx = _PLACE_USE_RX[place] = re.compile(
            rf"\b(?:in|near|around|across|throughout|outside|serving|serves?)\s+{the}(?:greater\s+|city\s+of\s+|town\s+of\s+)?{name}\b{product}"
            rf"|\b{name}\s*,\s*(?:on|ont|ontario|canada)\b"
            rf"|\b{name}\s+(?:area|region|county|district|township|lakes?)\b",
            re.IGNORECASE,
        )
    return bool(rx.search(" | ".join([page.title, page.h1, *(h.get("text", "") for h in page.headings or []), page.text])))


def location_coverage(
    competitor_pages: dict[str, list],
    our_pages: list,
) -> list[dict]:
    """Which Ontario places each site targets (dedicated pages weigh more than mentions).

    A competitor page counts only when it uses the name as a place. Our own pages count on any
    mention, so a location gap is never reported for a place we already write about.
    """
    rows: dict[str, dict] = {}

    def bump(place: str, domain: str | None, dedicated: bool) -> None:
        row = rows.setdefault(
            place,
            {"place": place, "region": region_for_place(place), "competitors": {}, "competitor_dedicated": 0,
             "our_mentions": 0, "our_dedicated": 0},
        )
        if domain is None:
            row["our_mentions"] += 1
            row["our_dedicated"] += int(dedicated)
        else:
            row["competitors"][domain] = row["competitors"].get(domain, 0) + 1
            row["competitor_dedicated"] += int(dedicated)

    for domain, pages in competitor_pages.items():
        for p in pages:
            for place in p.places:
                if used_as_place(place, p):
                    bump(place, domain, p.page_type == "location")
    for p in our_pages:
        for place in p.places:
            bump(place, None, p.page_type == "location")

    out = []
    for row in rows.values():
        row["competitor_domains"] = len(row["competitors"])
        row["gap"] = row["our_dedicated"] == 0 and (row["competitor_dedicated"] > 0 or row["competitor_domains"] >= 2)
        out.append(row)
    out.sort(key=lambda r: (r["gap"], r["competitor_dedicated"], r["competitor_domains"]), reverse=True)
    return out


def page_type_matrix(snapshots: dict[str, dict], our_domain: str) -> list[dict]:
    """Page-type counts per domain, e.g. how many location / FAQ / pricing pages each site has."""
    types = sorted({t for s in snapshots.values() for t in s.get("page_types", {})})
    rows = []
    for t in types:
        row = {"page_type": t, "ours": snapshots.get(our_domain, {}).get("page_types", {}).get(t, 0), "competitors": {}}
        for domain, s in snapshots.items():
            if domain != our_domain:
                row["competitors"][domain] = s.get("page_types", {}).get(t, 0)
        row["competitor_max"] = max(row["competitors"].values(), default=0)
        rows.append(row)
    rows.sort(key=lambda r: r["competitor_max"] - r["ours"], reverse=True)
    return rows


_SAME_MEANING = {"cost": "price", "costs": "price", "prices": "price", "pricing": "price"}


def _match_form(word: str) -> str:
    """A page titled '... Prices' targets a '... cost' query."""
    return _SAME_MEANING.get(word, word)


def find_covering_page(keyword: str, pages: list) -> tuple[str | None, float]:
    """Best page on a site that targets a keyword (token overlap in title/H1/headings/URL)."""
    kw = [_match_form(w) for w in tokens(keyword) if w not in STOPWORDS]
    if not kw:
        return None, 0.0
    best_url, best = None, 0.0
    for p in pages:
        head = " ".join(
            [p.title, p.h1, " ".join(h.get("text", "") for h in (p.headings or [])[:15]), p.url.replace("-", " ").replace("/", " ")]
        ).lower()
        head_tokens = {_match_form(t) for t in tokens(head)}
        hit = sum(1 for w in kw if w in head_tokens or (w.endswith("s") and w[:-1] in head_tokens) or f"{w}s" in head_tokens)
        score = hit / len(kw)
        if score > best:
            best_url, best = p.url, score
    return best_url, best
