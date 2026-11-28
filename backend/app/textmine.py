"""Deterministic content analysis: topic extraction, coverage matrix, location and page-type gaps.

Everything here is traceable to crawled pages, so every gap shown in the dashboard has evidence.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from typing import Iterable, Protocol

from .regions import region_for_place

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
need needs want wants check come often free
""".split()
)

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


class PageLike(Protocol):
    url: str
    title: str
    h1: str
    headings: list
    text: str


def tokens(text: str) -> list[str]:
    return [w.replace("’", "'").strip("'") for w in WORD_RX.findall(text.lower())]


def ngrams(words: list[str], n: int) -> Iterable[str]:
    for i in range(len(words) - n + 1):
        gram = words[i : i + n]
        if gram[0] in STOPWORDS or gram[-1] in STOPWORDS:
            continue
        if sum(1 for w in gram if w in STOPWORDS) > (n - 2):
            continue
        if any(len(w) < 3 and not w.isdigit() for w in (gram[0], gram[-1])):
            continue
        yield " ".join(gram)


def page_terms(page: PageLike) -> Counter:
    """Weighted 1-3 gram counts. Headings and titles carry more weight than body copy."""
    counts: Counter = Counter()
    heading_text = " ".join(h.get("text", "") for h in page.headings or [])
    weighted = ((page.title, 4), (page.h1, 4), (heading_text, 3), (page.text, 1))
    for text, weight in weighted:
        low = text.lower()
        for phrase in BOILERPLATE_PHRASES:
            low = low.replace(phrase, " ")
        words = tokens(low)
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

    def to_dict(self) -> dict:
        return {
            "topic": self.topic,
            "competitor_pages": self.competitor_pages,
            "our_pages": self.our_pages,
            "competitor_domains": self.competitor_domains,
            "total_competitor_pages": self.total_competitor_pages,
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


def _heading_text(page: PageLike) -> str:
    return " ".join([page.title, page.h1, *(h.get("text", "") for h in page.headings or [])]).lower()


COVERED_MIN_WEIGHT = 3  # one heading mention (weight 3-4) or three body mentions


def topic_coverage(
    competitor_pages: dict[str, list[PageLike]],
    our_pages: list[PageLike],
    limit: int = 60,
) -> list[TopicCoverage]:
    """Build a topic x domain coverage matrix from what each site emphasises."""
    doc_freq: dict[str, Counter] = defaultdict(Counter)
    weights: Counter = Counter()
    in_heading: Counter = Counter()
    examples: dict[str, list[str]] = defaultdict(list)

    for domain, pages in competitor_pages.items():
        for p in _distinct_pages(pages):
            counts = page_terms(p)
            heads = _heading_text(p)
            for term, _ in counts.most_common(60):
                if " " not in term:  # keep single words out of the matrix; they're too vague
                    continue
                if is_brand_term(term, domain):
                    continue
                doc_freq[term][domain] += 1
                weights[term] += counts[term]
                if term in heads:
                    in_heading[term] += 1
                if len(examples[term]) < 3:
                    examples[term].append(p.url)

    # We cover a topic when one of our pages uses it in a heading or repeatedly in the copy.
    ours: Counter = Counter()
    for p in our_pages:
        counts = page_terms(p)
        for term in doc_freq:
            if counts.get(term, 0) >= COVERED_MIN_WEIGHT:
                ours[term] += 1

    rows: list[TopicCoverage] = []
    for term, per_domain in doc_freq.items():
        total = sum(per_domain.values())
        if total < 2:
            continue
        # Body-copy phrases from a single site are usually prose, not topics.
        if len(per_domain) < 2 and in_heading[term] == 0:
            continue
        our_count = ours.get(term, 0)
        rows.append(
            TopicCoverage(
                topic=term,
                competitor_pages=dict(per_domain),
                our_pages=our_count,
                competitor_domains=len(per_domain),
                total_competitor_pages=total,
                weight=weights[term] / max(1, total),
                example_urls=examples[term],
            )
        )
    rows.sort(key=lambda r: (r.competitor_domains, r.total_competitor_pages, r.weight), reverse=True)
    return _dedupe_topics(rows, limit)


def location_coverage(
    competitor_pages: dict[str, list],
    our_pages: list,
) -> list[dict]:
    """Which Ontario places each site targets (dedicated pages weigh more than mentions)."""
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


def find_covering_page(keyword: str, pages: list) -> tuple[str | None, float]:
    """Best page on a site that targets a keyword (token overlap in title/H1/headings/URL)."""
    kw = [w for w in tokens(keyword) if w not in STOPWORDS]
    if not kw:
        return None, 0.0
    best_url, best = None, 0.0
    for p in pages:
        head = " ".join(
            [p.title, p.h1, " ".join(h.get("text", "") for h in (p.headings or [])[:15]), p.url.replace("-", " ").replace("/", " ")]
        ).lower()
        head_tokens = set(tokens(head))
        hit = sum(1 for w in kw if w in head_tokens or (w.endswith("s") and w[:-1] in head_tokens) or f"{w}s" in head_tokens)
        score = hit / len(kw)
        if score > best:
            best_url, best = p.url, score
    return best_url, best
