"""Historical competitor tracking: what changed on a site between two crawls."""

from __future__ import annotations

from datetime import timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import CrawlSnapshot, Page


def previous_snapshot(db: Session, domain: str, before_id: int) -> CrawlSnapshot | None:
    return db.scalars(
        select(CrawlSnapshot)
        .where(CrawlSnapshot.domain == domain, CrawlSnapshot.id < before_id, CrawlSnapshot.pages_count > 0)
        .order_by(CrawlSnapshot.id.desc())
        .limit(1)
    ).first()


def diff_pages(prev: list[Page], cur: list[Page]) -> dict:
    prev_by_url = {p.url: p for p in prev}
    cur_by_url = {p.url: p for p in cur}
    new = [u for u in cur_by_url if u not in prev_by_url]
    removed = [u for u in prev_by_url if u not in cur_by_url]
    changed = []
    for url, page in cur_by_url.items():
        old = prev_by_url.get(url)
        if not old:
            continue
        if old.content_hash != page.content_hash or old.title != page.title:
            changed.append(
                {
                    "url": url,
                    "title": page.title,
                    "old_title": old.title if old.title != page.title else None,
                    "word_delta": page.word_count - old.word_count,
                }
            )
    changed.sort(key=lambda c: abs(c["word_delta"]), reverse=True)
    return {
        "new_count": len(new),
        "removed_count": len(removed),
        "changed_count": len(changed),
        "new_pages": [{"url": u, "title": cur_by_url[u].title, "page_type": cur_by_url[u].page_type} for u in new[:50]],
        "removed_pages": [{"url": u, "title": prev_by_url[u].title} for u in removed[:50]],
        "changed_pages": changed[:50],
    }


def diff_snapshot(db: Session, snap: CrawlSnapshot) -> dict | None:
    prev = previous_snapshot(db, snap.domain, snap.id)
    if prev is None:
        return None
    result = diff_pages(list(prev.pages), list(snap.pages))
    result["previous_snapshot_id"] = prev.id
    created = prev.created_at if prev.created_at.tzinfo else prev.created_at.replace(tzinfo=timezone.utc)
    result["previous_at"] = created.isoformat()
    return result
