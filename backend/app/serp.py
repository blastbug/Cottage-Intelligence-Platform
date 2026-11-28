"""SERP + keyword-metric providers.

* `claude_web_search` – live web results through Claude's server-side web search tool, localised to an
  Ontario city. Real, current results; ordering comes from the search provider Claude uses, not Google.
* `dataforseo` – licensed Google organic SERPs, Google Ads search volume and keyword difficulty.
  Enabled automatically when DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD are set.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass

import httpx

from . import ai
from .config import get_settings

log = logging.getLogger(__name__)

DIRECTORY_DOMAINS = {
    "yelp.ca", "yelp.com", "houzz.com", "houzz.ca", "homestars.com", "yellowpages.ca", "bbb.org",
    "threebestrated.ca", "trustedpros.ca", "angi.com", "homeadvisor.com", "thumbtack.com", "clutch.co",
    "yably.ca", "canpages.ca", "411.ca", "cylex-canada.ca", "tripadvisor.ca", "tripadvisor.com",
}
MARKETPLACE_DOMAINS = {
    "kijiji.ca", "amazon.ca", "amazon.com", "homedepot.ca", "homedepot.com", "costco.ca", "costco.com",
    "wayfair.ca", "facebook.com/marketplace", "realtor.ca", "zillow.com", "lowes.ca", "rona.ca", "etsy.com",
}
FORUM_DOMAINS = {"reddit.com", "quora.com", "redflagdeals.com", "forums.redflagdeals.com", "houzz.com/discussions"}
SOCIAL_DOMAINS = {"facebook.com", "instagram.com", "pinterest.com", "pinterest.ca", "tiktok.com", "x.com", "twitter.com", "linkedin.com"}
MEDIA_DOMAINS = {"youtube.com", "cbc.ca", "thestar.com", "theglobeandmail.com", "cottagelife.com", "nationalpost.com", "ctvnews.ca", "globalnews.ca", "wikipedia.org", "en.wikipedia.org"}


def result_kind(domain: str) -> str:
    d = domain.lower().removeprefix("www.")
    for kind, group in (
        ("forum", FORUM_DOMAINS), ("marketplace", MARKETPLACE_DOMAINS), ("directory", DIRECTORY_DOMAINS),
        ("social", SOCIAL_DOMAINS), ("media", MEDIA_DOMAINS),
    ):
        if any(d == g or d.endswith("." + g) for g in group):
            return kind
    return "site"


@dataclass
class SerpItem:
    position: int
    url: str
    domain: str
    title: str
    page_age: str = ""


class SerpProviderError(RuntimeError):
    pass


def collect_serp(query: str, city: str) -> tuple[str, list[SerpItem]]:
    """Return (provider_name, ordered results) for a query localised to an Ontario city."""
    settings = get_settings()
    if settings.dataforseo_available:
        return "dataforseo", _dataforseo_serp(query, city)
    if settings.ai_available:
        try:
            raw = ai.web_search_serp(query, city)
        except ai.AIError as exc:
            raise SerpProviderError(str(exc)) from exc
        return "claude_web_search", [
            SerpItem(r["position"], r["url"], ai.domain_of(r["url"]), r["title"], r.get("page_age", "")) for r in raw
        ]
    raise SerpProviderError("No SERP provider configured (add ANTHROPIC_API_KEY or DataForSEO credentials)")


# --------------------------------------------------------------------------- DataForSEO

DFS_BASE = "https://api.dataforseo.com/v3"


def _dfs_post(path: str, payload: list[dict]) -> dict:
    settings = get_settings()
    try:
        resp = httpx.post(
            f"{DFS_BASE}{path}",
            json=payload,
            auth=(settings.dataforseo_login, settings.dataforseo_password),
            timeout=120,
        )
        resp.raise_for_status()
    except httpx.HTTPError as exc:
        raise SerpProviderError(f"DataForSEO request failed: {exc}") from exc
    data = resp.json()
    task = (data.get("tasks") or [{}])[0]
    if task.get("status_code") not in (20000, None):
        raise SerpProviderError(f"DataForSEO: {task.get('status_message')}")
    return task


def _dfs_location(city: str) -> str:
    return f"{city},Ontario,Canada"


def _dataforseo_serp(query: str, city: str) -> list[SerpItem]:
    task = _dfs_post(
        "/serp/google/organic/live/advanced",
        [{"keyword": query, "location_name": _dfs_location(city), "language_code": "en", "depth": 20}],
    )
    items = ((task.get("result") or [{}])[0] or {}).get("items") or []
    out: list[SerpItem] = []
    for it in items:
        if it.get("type") != "organic":
            continue
        out.append(
            SerpItem(
                position=len(out) + 1,
                url=it.get("url", ""),
                domain=(it.get("domain") or "").removeprefix("www."),
                title=it.get("title", ""),
                page_age=it.get("timestamp") or "",
            )
        )
    return out


def keyword_metrics(keywords: list[str]) -> dict[str, dict]:
    """Search volume + difficulty from DataForSEO. Returns {} when not configured."""
    settings = get_settings()
    if not settings.dataforseo_available or not keywords:
        return {}
    metrics: dict[str, dict] = {}
    clean = [re.sub(r"\s+", " ", k.strip().lower()) for k in keywords][:700]
    task = _dfs_post(
        "/keywords_data/google_ads/search_volume/live",
        [{"keywords": clean, "location_name": "Ontario,Canada", "language_code": "en"}],
    )
    for row in task.get("result") or []:
        metrics.setdefault(row["keyword"], {})["volume"] = row.get("search_volume")
    try:
        task = _dfs_post(
            "/dataforseo_labs/google/bulk_keyword_difficulty/live",
            [{"keywords": clean, "location_name": "Canada", "language_code": "en"}],
        )
        for row in ((task.get("result") or [{}])[0] or {}).get("items") or []:
            metrics.setdefault(row["keyword"], {})["difficulty"] = row.get("keyword_difficulty")
    except SerpProviderError as exc:
        log.warning("keyword difficulty unavailable: %s", exc)
    return metrics
