from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    our_domain: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    competitors: Mapped[list["Competitor"]] = relationship(
        back_populates="project", cascade="all, delete-orphan", order_by="Competitor.id"
    )


class Competitor(Base):
    __tablename__ = "competitors"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    domain: Mapped[str] = mapped_column(String(255))
    start_url: Mapped[str] = mapped_column(String(1000))
    label: Mapped[str] = mapped_column(String(200), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    project: Mapped[Project] = relationship(back_populates="competitors")


class Run(Base):
    """One execution of the full workflow: collect -> analyze -> discover -> score -> recommend."""

    __tablename__ = "runs"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    status: Mapped[str] = mapped_column(String(20), default="queued")  # queued|running|completed|failed
    stage: Mapped[str] = mapped_column(String(30), default="queued")
    progress: Mapped[float] = mapped_column(Float, default=0.0)
    region: Mapped[str] = mapped_column(String(40), default="ontario")
    params: Mapped[dict] = mapped_column(JSON, default=dict)
    log: Mapped[list] = mapped_column(JSON, default=list)
    summary: Mapped[dict] = mapped_column(JSON, default=dict)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class CrawlSnapshot(Base):
    """A crawl of one domain at one point in time. Consecutive snapshots give competitor history."""

    __tablename__ = "crawl_snapshots"

    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"), index=True)
    domain: Mapped[str] = mapped_column(String(255), index=True)
    is_ours: Mapped[bool] = mapped_column(Boolean, default=False)
    pages_count: Mapped[int] = mapped_column(Integer, default=0)
    stats: Mapped[dict] = mapped_column(JSON, default=dict)
    diff: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    pages: Mapped[list["Page"]] = relationship(back_populates="snapshot", cascade="all, delete-orphan")


class Page(Base):
    __tablename__ = "pages"

    id: Mapped[int] = mapped_column(primary_key=True)
    snapshot_id: Mapped[int] = mapped_column(ForeignKey("crawl_snapshots.id", ondelete="CASCADE"), index=True)
    url: Mapped[str] = mapped_column(String(2000))
    status_code: Mapped[int] = mapped_column(Integer, default=200)
    title: Mapped[str] = mapped_column(Text, default="")
    meta_description: Mapped[str] = mapped_column(Text, default="")
    h1: Mapped[str] = mapped_column(Text, default="")
    headings: Mapped[list] = mapped_column(JSON, default=list)
    word_count: Mapped[int] = mapped_column(Integer, default=0)
    page_type: Mapped[str] = mapped_column(String(40), default="other")
    schema_types: Mapped[list] = mapped_column(JSON, default=list)
    has_faq: Mapped[bool] = mapped_column(Boolean, default=False)
    places: Mapped[list] = mapped_column(JSON, default=list)
    internal_links: Mapped[int] = mapped_column(Integer, default=0)
    images: Mapped[int] = mapped_column(Integer, default=0)
    images_missing_alt: Mapped[int] = mapped_column(Integer, default=0)
    content_hash: Mapped[str] = mapped_column(String(64), default="")
    text: Mapped[str] = mapped_column(Text, default="")

    snapshot: Mapped[CrawlSnapshot] = relationship(back_populates="pages")


class Keyword(Base):
    __tablename__ = "keywords"

    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"), index=True)
    keyword: Mapped[str] = mapped_column(String(300))
    cluster: Mapped[str] = mapped_column(String(200), default="")
    intent: Mapped[str] = mapped_column(String(30), default="commercial")
    region: Mapped[str] = mapped_column(String(40), default="ontario")
    source: Mapped[str] = mapped_column(String(40), default="")  # competitor_topic|location_gap|ai_expansion|seed
    demand_source: Mapped[str] = mapped_column(String(30), default="estimate")  # dataforseo|ai_estimate|heuristic
    volume: Mapped[int | None] = mapped_column(Integer, nullable=True)
    difficulty: Mapped[float | None] = mapped_column(Float, nullable=True)
    demand_estimate: Mapped[int] = mapped_column(Integer, default=3)  # 1..5
    rationale: Mapped[str] = mapped_column(Text, default="")
    serp_checked: Mapped[bool] = mapped_column(Boolean, default=False)


class SerpResult(Base):
    __tablename__ = "serp_results"

    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"), index=True)
    keyword_id: Mapped[int] = mapped_column(ForeignKey("keywords.id", ondelete="CASCADE"), index=True)
    provider: Mapped[str] = mapped_column(String(40))
    location: Mapped[str] = mapped_column(String(100))
    position: Mapped[int] = mapped_column(Integer)
    url: Mapped[str] = mapped_column(String(2000))
    domain: Mapped[str] = mapped_column(String(255))
    title: Mapped[str] = mapped_column(Text, default="")
    page_age: Mapped[str] = mapped_column(String(100), default="")
    is_ours: Mapped[bool] = mapped_column(Boolean, default=False)
    is_tracked_competitor: Mapped[bool] = mapped_column(Boolean, default=False)
    result_kind: Mapped[str] = mapped_column(String(30), default="site")  # site|directory|marketplace|forum|social|media


class Opportunity(Base):
    __tablename__ = "opportunities"

    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"), index=True)
    keyword_id: Mapped[int] = mapped_column(ForeignKey("keywords.id", ondelete="CASCADE"))
    score: Mapped[float] = mapped_column(Float)
    breakdown: Mapped[dict] = mapped_column(JSON, default=dict)
    gap_type: Mapped[str] = mapped_column(String(40))
    our_best_url: Mapped[str | None] = mapped_column(String(2000), nullable=True)
    our_position: Mapped[int | None] = mapped_column(Integer, nullable=True)
    competitors_covering: Mapped[list] = mapped_column(JSON, default=list)
    evidence: Mapped[list] = mapped_column(JSON, default=list)


class Recommendation(Base):
    __tablename__ = "recommendations"

    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"), index=True)
    rank: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(30), default="new_page")  # new_page|improve_page
    title: Mapped[str] = mapped_column(Text)
    target_keyword: Mapped[str] = mapped_column(String(300))
    secondary_keywords: Mapped[list] = mapped_column(JSON, default=list)
    slug: Mapped[str] = mapped_column(String(300), default="")
    page_type: Mapped[str] = mapped_column(String(40), default="")
    region: Mapped[str] = mapped_column(String(40), default="ontario")
    why: Mapped[str] = mapped_column(Text, default="")
    outline: Mapped[list] = mapped_column(JSON, default=list)
    competitors_to_beat: Mapped[list] = mapped_column(JSON, default=list)
    aeo_notes: Mapped[str] = mapped_column(Text, default="")
    priority: Mapped[str] = mapped_column(String(20), default="medium")
    effort: Mapped[str] = mapped_column(String(20), default="medium")
    score: Mapped[float] = mapped_column(Float, default=0.0)
    generated_by: Mapped[str] = mapped_column(String(30), default="ai")  # ai|rules


class Insight(Base):
    __tablename__ = "insights"

    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(30))  # competitor_weakness|quick_win|strategy|technical
    title: Mapped[str] = mapped_column(Text)
    detail: Mapped[str] = mapped_column(Text, default="")
    competitor: Mapped[str | None] = mapped_column(String(255), nullable=True)


class AeoCheck(Base):
    __tablename__ = "aeo_checks"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    run_id: Mapped[int | None] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"), nullable=True)
    engine: Mapped[str] = mapped_column(String(40))
    question: Mapped[str] = mapped_column(Text)
    mentioned: Mapped[bool] = mapped_column(Boolean, default=False)
    cited: Mapped[bool] = mapped_column(Boolean, default=False)
    cited_domains: Mapped[list] = mapped_column(JSON, default=list)
    competitors_mentioned: Mapped[list] = mapped_column(JSON, default=list)
    answer_excerpt: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
