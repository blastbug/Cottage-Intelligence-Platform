"""Ontario market regions used for SERP localisation, keyword modifiers and filtering."""

from __future__ import annotations

import re
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Region:
    id: str
    name: str
    serp_city: str  # city used to localise search results
    places: tuple[str, ...] = field(default_factory=tuple)


REGIONS: tuple[Region, ...] = (
    Region("ontario", "All Ontario", "Toronto", ()),
    Region(
        "gta",
        "Greater Toronto Area",
        "Toronto",
        ("Toronto", "Mississauga", "Brampton", "Vaughan", "Markham", "Oakville", "Burlington",
         "Pickering", "Ajax", "Whitby", "Oshawa", "Newmarket", "Aurora", "Richmond Hill",
         "Milton", "Caledon", "Durham", "York Region", "Halton", "Peel"),
    ),
    Region(
        "muskoka",
        "Muskoka & Parry Sound",
        "Huntsville",
        ("Muskoka", "Huntsville", "Bracebridge", "Gravenhurst", "Port Carling", "Parry Sound",
         "Lake of Bays", "Lake Rosseau", "Lake Joseph", "Georgian Bay Township"),
    ),
    Region(
        "georgian_bay",
        "Georgian Bay & Simcoe",
        "Barrie",
        ("Georgian Bay", "Collingwood", "Wasaga Beach", "Blue Mountains", "Midland", "Penetanguishene",
         "Barrie", "Orillia", "Innisfil", "Simcoe", "Owen Sound", "Tobermory", "Bruce Peninsula",
         "Meaford", "Lake Simcoe"),
    ),
    Region(
        "kawarthas",
        "Kawarthas & Haliburton",
        "Peterborough",
        ("Kawartha", "Kawarthas", "Peterborough", "Lindsay", "Bobcaygeon", "Fenelon Falls",
         "Haliburton", "Minden", "Buckhorn", "Bancroft", "Rice Lake"),
    ),
    Region(
        "eastern",
        "Eastern Ontario & Ottawa Valley",
        "Ottawa",
        ("Ottawa", "Kingston", "Brockville", "Belleville", "Prince Edward County", "Picton",
         "Thousand Islands", "Rideau", "Perth", "Pembroke", "Renfrew", "Ottawa Valley",
         "Cornwall", "Carleton Place", "Smiths Falls"),
    ),
    Region(
        "southwest",
        "Southwestern Ontario",
        "London",
        ("London", "Kitchener", "Waterloo", "Cambridge", "Guelph", "Hamilton", "Niagara",
         "St. Catharines", "Windsor", "Sarnia", "Grand Bend", "Goderich", "Bayfield",
         "Port Dover", "Lake Huron", "Lake Erie", "Stratford", "Woodstock", "Brantford"),
    ),
    Region(
        "northern",
        "Northern Ontario",
        "Sudbury",
        ("Sudbury", "North Bay", "Sault Ste. Marie", "Thunder Bay", "Timmins", "Temagami",
         "Manitoulin", "Kenora", "Lake of the Woods", "Elliot Lake", "Algonquin"),
    ),
)

REGION_BY_ID = {r.id: r for r in REGIONS}

ALL_PLACES: tuple[str, ...] = tuple(sorted({p for r in REGIONS for p in r.places}, key=len, reverse=True))


def get_region(region_id: str | None) -> Region:
    return REGION_BY_ID.get(region_id or "ontario", REGIONS[0])


def region_for_place(place: str) -> str | None:
    low = place.lower()
    for r in REGIONS:
        if any(p.lower() == low for p in r.places):
            return r.id
    return None


def _norm(text: str) -> str:
    return " " + re.sub(r"[^a-z0-9]+", " ", text.lower()).strip() + " "


_PLACE_NEEDLES: tuple[tuple[str, str], ...] = tuple((p, _norm(p)) for p in ALL_PLACES)


def places_in(text: str) -> list[str]:
    """Return Ontario places mentioned in text or a URL (word-boundary match)."""
    hay = _norm(text)
    return [place for place, needle in _PLACE_NEEDLES if needle in hay]
