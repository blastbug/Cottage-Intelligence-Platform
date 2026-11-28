"""Claude API integration.

Three uses, all through the official Anthropic SDK:
  1. Structured reasoning (keyword expansion, strategic recommendations) via `messages.parse` + Pydantic.
  2. Live SERP capture via the server-side web search tool (raw, ordered results are read straight
     from the `web_search_tool_result` block, not from the model's prose).
  3. AEO checks: ask the buyer's question the way a customer would and record who gets cited.
"""

from __future__ import annotations

import logging
from typing import Literal, TypeVar
from urllib.parse import urlparse

import anthropic
from pydantic import BaseModel, Field

from .config import get_settings

log = logging.getLogger(__name__)

FALLBACK_BETA = "server-side-fallback-2026-07-01"
T = TypeVar("T", bound=BaseModel)


class AIError(RuntimeError):
    pass


_client: anthropic.Anthropic | None = None


def client() -> anthropic.Anthropic:
    global _client
    if _client is None:
        _client = anthropic.Anthropic(max_retries=3, timeout=300.0)
    return _client


def _check_stop(resp) -> None:
    if resp.stop_reason == "refusal":
        details = getattr(resp, "stop_details", None)
        raise AIError(f"Model declined the request ({getattr(details, 'category', None) or 'unspecified'})")
    if resp.stop_reason == "max_tokens":
        raise AIError("Model output was truncated (max_tokens reached)")


def _usage(resp) -> dict:
    u = getattr(resp, "usage", None)
    return {"input_tokens": getattr(u, "input_tokens", 0) or 0, "output_tokens": getattr(u, "output_tokens", 0) or 0}


# --------------------------------------------------------------------------- structured reasoning


def structured(
    output_model: type[T],
    system: str,
    prompt: str,
    effort: Literal["low", "medium", "high", "xhigh"] = "medium",
    max_tokens: int = 16000,
) -> tuple[T, dict]:
    """Ask Claude for a response that validates against `output_model`."""
    settings = get_settings()
    try:
        resp = client().beta.messages.parse(
            model=settings.anthropic_model,
            max_tokens=max_tokens,
            betas=[FALLBACK_BETA],
            fallbacks="default",
            output_config={"effort": effort},
            system=system,
            messages=[{"role": "user", "content": prompt}],
            output_format=output_model,
        )
    except anthropic.AuthenticationError as exc:
        raise AIError("Anthropic credentials are missing or invalid (set ANTHROPIC_API_KEY in .env)") from exc
    except anthropic.RateLimitError as exc:
        raise AIError("Anthropic rate limit reached; try again shortly") from exc
    except anthropic.APIStatusError as exc:
        raise AIError(f"Anthropic API error {exc.status_code}: {exc.message}") from exc
    except anthropic.APIConnectionError as exc:
        raise AIError("Could not reach the Anthropic API") from exc
    _check_stop(resp)
    parsed = resp.parsed_output
    if parsed is None:
        raise AIError("Model response did not match the expected schema")
    return parsed, _usage(resp)


# --------------------------------------------------------------------------- web search (SERP + AEO)


def _location(city: str) -> dict:
    return {"type": "approximate", "city": city, "region": "Ontario", "country": "CA", "timezone": "America/Toronto"}


def _search_request(messages: list, tools: list, max_tokens: int, effort: str):
    settings = get_settings()
    return client().beta.messages.create(
        model=settings.anthropic_model,
        max_tokens=max_tokens,
        betas=[FALLBACK_BETA],
        fallbacks="default",
        output_config={"effort": effort},
        tools=tools,
        messages=messages,
    )


def _run_with_search(prompt: str, tools: list, max_tokens: int = 4000, effort: str = "low"):
    """Run a web-search turn, resuming `pause_turn` a bounded number of times."""
    messages: list = [{"role": "user", "content": prompt}]
    try:
        resp = _search_request(messages, tools, max_tokens, effort)
        for _ in range(3):
            if resp.stop_reason != "pause_turn":
                break
            messages = [messages[0], {"role": "assistant", "content": resp.content}]
            resp = _search_request(messages, tools, max_tokens, effort)
    except anthropic.AuthenticationError as exc:
        raise AIError("Anthropic credentials are missing or invalid (set ANTHROPIC_API_KEY in .env)") from exc
    except anthropic.APIStatusError as exc:
        raise AIError(f"Anthropic API error {exc.status_code}: {exc.message}") from exc
    except anthropic.APIConnectionError as exc:
        raise AIError("Could not reach the Anthropic API") from exc
    if resp.stop_reason == "refusal":
        _check_stop(resp)
    return resp


def _search_results(resp) -> list[dict]:
    """Ordered results from every web_search_tool_result block in the response."""
    out: list[dict] = []
    for block in resp.content:
        if getattr(block, "type", "") != "web_search_tool_result":
            continue
        content = getattr(block, "content", None)
        if not isinstance(content, list):  # error object, e.g. max_uses_exceeded
            log.warning("web search error: %s", getattr(content, "error_code", content))
            continue
        for item in content:
            url = getattr(item, "url", None)
            if url:
                out.append({"url": url, "title": getattr(item, "title", "") or "", "page_age": getattr(item, "page_age", "") or ""})
    return out


def web_search_serp(query: str, city: str) -> list[dict]:
    """Collect live search results for `query` as seen from `city`, Ontario."""
    tools = [{"type": "web_search_20250305", "name": "web_search", "max_uses": 1, "user_location": _location(city)}]
    prompt = (
        f'Run exactly one web search for this exact query, with no changes: "{query}". '
        "Do not search again. After the search, reply with the single word DONE."
    )
    resp = _run_with_search(prompt, tools, max_tokens=2000, effort="low")
    seen: set[str] = set()
    results = []
    for r in _search_results(resp):
        if r["url"] in seen:
            continue
        seen.add(r["url"])
        results.append({**r, "position": len(results) + 1})
    return results


def aeo_answer(question: str, city: str) -> dict:
    """Answer a buyer question like an AI assistant would, and record what it relied on."""
    tools = [{"type": "web_search_20260209", "name": "web_search", "max_uses": 3, "user_location": _location(city)}]
    prompt = (
        "A homeowner in Ontario, Canada asks you the question below. Answer it the way a helpful AI assistant "
        "would for a real buyer: be specific, name the companies or sources you would recommend, and keep it "
        f"under 250 words.\n\nQuestion: {question}"
    )
    resp = _run_with_search(prompt, tools, max_tokens=8000, effort="low")
    text_parts: list[str] = []
    cited: list[str] = []
    for block in resp.content:
        if getattr(block, "type", "") == "text":
            text_parts.append(block.text)
            for c in getattr(block, "citations", None) or []:
                url = getattr(c, "url", None)
                if url:
                    cited.append(url)
    sources = [r["url"] for r in _search_results(resp)]
    return {
        "answer": "".join(text_parts).strip(),
        "cited_urls": list(dict.fromkeys(cited)),
        "source_urls": list(dict.fromkeys(sources)),
        "usage": _usage(resp),
    }


def domain_of(url: str) -> str:
    return (urlparse(url).hostname or "").lower().removeprefix("www.")


# --------------------------------------------------------------------------- output schemas

Intent = Literal["transactional", "commercial", "local", "informational", "navigational"]


class KeywordIdea(BaseModel):
    keyword: str = Field(description="A search query a real buyer would type, lowercase")
    cluster: str = Field(description="Short topic cluster name, e.g. 'bunkies', 'prefab cottage pricing'")
    intent: Intent
    demand_estimate: int = Field(description="Relative search demand in Ontario, 1 (niche) to 5 (very high)")
    region_id: str = Field(description="One of the region ids provided, or 'ontario'")
    rationale: str = Field(description="One sentence: why this keyword matters, citing the evidence given")


class KeywordPlan(BaseModel):
    keywords: list[KeywordIdea]


class RecommendationOut(BaseModel):
    kind: Literal["new_page", "improve_page"]
    target_keyword: str = Field(description="Must be one of the scored opportunity keywords provided")
    title: str = Field(description="Proposed SEO title tag (under 60 characters)")
    slug: str = Field(description="Proposed URL path, e.g. /prefab-cottages-muskoka")
    page_type: str = Field(description="location | model | pricing | guide | faq | comparison | process | other")
    region_id: str
    secondary_keywords: list[str]
    why: str = Field(description="2-3 sentences of evidence: score drivers, who ranks, what competitors cover")
    outline: list[str] = Field(description="5-8 H2 sections the page should cover")
    competitors_to_beat: list[str] = Field(description="Domains currently ranking or covering this topic")
    aeo_notes: str = Field(description="How to structure the page so AI answer engines quote it")
    priority: Literal["high", "medium", "low"]
    effort: Literal["low", "medium", "high"]


class InsightOut(BaseModel):
    kind: Literal["competitor_weakness", "quick_win", "strategy", "technical"]
    title: str
    detail: str = Field(description="2-3 sentences, specific and grounded in the data provided")
    competitor: str | None = Field(default=None, description="Competitor domain this is about, if any")


class StrategyPlan(BaseModel):
    executive_summary: str = Field(description="4-6 sentences for the business owner")
    recommendations: list[RecommendationOut]
    insights: list[InsightOut]
