"""Transparent opportunity scoring.

score = 0.30·demand + 0.25·gap + 0.20·intent + 0.15·competition + 0.10·regional   (each 0-100)

Every component is returned in the breakdown so the dashboard can explain *why* a keyword ranks.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

WEIGHTS = {"demand": 0.30, "gap": 0.25, "intent": 0.20, "competition": 0.15, "regional": 0.10}

INTENT_VALUE = {"transactional": 100, "local": 90, "commercial": 80, "informational": 45, "navigational": 10}

COVERED_THRESHOLD = 0.67


@dataclass
class KeywordSignals:
    keyword: str
    intent: str
    region: str
    source: str
    demand_estimate: int = 3
    volume: int | None = None
    difficulty: float | None = None
    region_in_keyword: bool = False
    serp_checked: bool = False
    our_position: int | None = None
    our_best_url: str | None = None
    our_coverage: float = 0.0
    serp_kinds: list[str] = field(default_factory=list)  # result kinds for the top 10 results
    tracked_competitors_ranking: list[str] = field(default_factory=list)
    competitors_covering: list[str] = field(default_factory=list)


@dataclass
class ScoredOpportunity:
    score: float
    gap_type: str
    breakdown: dict
    evidence: list[str]


def _clamp(x: float) -> float:
    return max(0.0, min(100.0, x))


def demand_component(s: KeywordSignals) -> tuple[float, str]:
    if s.volume is not None:
        return _clamp(25 * math.log10(s.volume + 1)), "volume"
    return _clamp(20 * max(1, min(5, s.demand_estimate))), "estimate"


def gap_component(s: KeywordSignals) -> float:
    covered = s.our_coverage >= COVERED_THRESHOLD
    if s.our_position is not None:
        if s.our_position <= 3:
            return 5
        if s.our_position <= 10:
            return 35
        return 60
    if s.serp_checked:
        return 70 if covered else 100
    return 40 if covered else 90


def competition_component(s: KeywordSignals) -> float:
    """Higher = easier to win (weak SERP, few strong competitors)."""
    parts: list[float] = []
    if s.serp_checked and s.serp_kinds:
        top = s.serp_kinds[:10]
        weak_share = sum(1 for k in top if k != "site") / len(top)
        parts.append(_clamp(40 + 60 * weak_share - 8 * len(s.tracked_competitors_ranking)))
    if s.difficulty is not None:
        parts.append(_clamp(100 - s.difficulty))
    if not parts:
        # No SERP data: heavy competitor coverage implies a contested topic.
        parts.append(_clamp(65 - 10 * len(s.competitors_covering)))
    return sum(parts) / len(parts)


def regional_component(s: KeywordSignals) -> float:
    if s.region_in_keyword:
        return 100
    if "ontario" in s.keyword.lower():
        return 75
    return 50


def gap_type(s: KeywordSignals) -> str:
    if s.our_position is not None and s.our_position <= 3:
        return "defend"
    if s.our_position is not None or s.our_coverage >= COVERED_THRESHOLD:
        return "improve_page"
    if s.source == "location_gap" or s.region_in_keyword:
        return "location_gap"
    return "new_page"


def score(s: KeywordSignals) -> ScoredOpportunity:
    demand, demand_basis = demand_component(s)
    comps = {
        "demand": demand,
        "gap": gap_component(s),
        "intent": float(INTENT_VALUE.get(s.intent, 50)),
        "competition": competition_component(s),
        "regional": regional_component(s),
    }
    total = sum(comps[k] * w for k, w in WEIGHTS.items())

    evidence: list[str] = []
    if s.volume is not None:
        evidence.append(f"{s.volume:,} monthly searches (DataForSEO)")
    else:
        evidence.append(f"Estimated demand {s.demand_estimate}/5")
    if s.serp_checked:
        if s.our_position:
            evidence.append(f"We rank #{s.our_position}")
        else:
            evidence.append("We don't appear in the results we collected")
        weak = sum(1 for k in s.serp_kinds[:10] if k != "site")
        if weak:
            evidence.append(f"{weak} of the top {min(10, len(s.serp_kinds))} results are directories, forums or marketplaces")
        if s.tracked_competitors_ranking:
            evidence.append("Ranking competitors: " + ", ".join(s.tracked_competitors_ranking))
    if s.competitors_covering:
        evidence.append("Covered by: " + ", ".join(s.competitors_covering))
    if s.our_best_url and s.our_coverage >= COVERED_THRESHOLD:
        evidence.append(f"Closest page of ours: {s.our_best_url}")
    elif not s.our_best_url or s.our_coverage < COVERED_THRESHOLD:
        evidence.append("No page of ours targets this query")

    return ScoredOpportunity(
        score=round(total, 1),
        gap_type=gap_type(s),
        breakdown={**{k: round(v, 1) for k, v in comps.items()}, "weights": WEIGHTS, "demand_basis": demand_basis},
        evidence=evidence,
    )
