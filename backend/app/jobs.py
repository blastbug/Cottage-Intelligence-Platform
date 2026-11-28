"""Background job execution.

The prototype runs jobs in-process on a single worker thread so it needs no Redis or broker.
`submit()` is the only entry point; swapping it for a Celery task (`run_pipeline.delay(run_id)`)
is the production path and needs no changes elsewhere.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

from sqlalchemy import select, update

from .db import session_scope
from .models import Run
from .pipeline import run_pipeline

_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="pipeline")


def submit(run_id: int) -> None:
    _executor.submit(run_pipeline, run_id)


def recover_interrupted_runs() -> None:
    """Runs left 'running' by a server restart can't resume; mark them failed so the UI is honest."""
    with session_scope() as db:
        db.execute(
            update(Run)
            .where(Run.status.in_(["running", "queued"]))
            .values(status="failed", error="Interrupted by a server restart")
        )


def active_run_id() -> int | None:
    with session_scope() as db:
        return db.scalars(select(Run.id).where(Run.status.in_(["running", "queued"])).limit(1)).first()
