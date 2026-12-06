"""Private consent, publisher-event and outbound state for county follow email."""

from sqlalchemy import BigInteger, CheckConstraint, Column, Date, DateTime, ForeignKey, Identity, Index, Integer, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID

from models import Base


class CountyFollowEmailPreference(Base):
    __tablename__ = "county_follow_email_preferences"
    __table_args__ = (
        UniqueConstraint("account_id", "county_id", name="uq_county_follow_email_preference"),
        Index("ix_county_follow_email_preference_county", "county_id", "consented_at"),
    )

    id = Column(BigInteger, Identity(), primary_key=True)
    account_id = Column(UUID(as_uuid=True), nullable=False)
    county_id = Column(Integer, ForeignKey("entities.id", ondelete="CASCADE"), nullable=False)
    # The active watchlist is Supabase UUID-owned; the historical local
    # integer-user watchlist is a separate database contract.
    watchlist_id = Column(BigInteger, nullable=False)
    email_binding = Column(String(64), nullable=False)
    notice_version = Column(String(32), nullable=False)
    notice_language = Column(String(5), nullable=False)
    notice_digest = Column(String(64), nullable=False)
    consented_at = Column(DateTime(timezone=True), nullable=False)
    opted_out_at = Column(DateTime(timezone=True))


class CountyFollowPublication(Base):
    __tablename__ = "county_follow_publications"
    __table_args__ = (
        UniqueConstraint("county_id", "series", "period_start", "period_end", name="uq_county_follow_publication_period"),
        CheckConstraint("series IN ('budget', 'audit_executive', 'audit_assembly')", name="ck_county_follow_publication_series"),
        CheckConstraint("period_start <= period_end", name="ck_county_follow_publication_period"),
    )

    id = Column(BigInteger, Identity(), primary_key=True)
    county_id = Column(Integer, ForeignKey("entities.id", ondelete="CASCADE"), nullable=False)
    series = Column(String(32), nullable=False)
    period_start = Column(Date, nullable=False)
    period_end = Column(Date, nullable=False)
    published_on = Column(Date, nullable=False)
    document_id = Column(Integer, ForeignKey("source_documents.id", ondelete="SET NULL"))
    document_digest = Column(String(64), nullable=False)
    source_record_id = Column(Integer)
    report_url = Column(String(600), nullable=False)
    accepted_at = Column(DateTime(timezone=True), nullable=False)
    withdrawn_at = Column(DateTime(timezone=True))


class CountyFollowEmailDelivery(Base):
    __tablename__ = "county_follow_email_deliveries"
    __table_args__ = (
        UniqueConstraint("publication_id", "preference_id", name="uq_county_follow_email_delivery"),
        Index("ix_county_follow_email_delivery_ready", "status", "available_at"),
        CheckConstraint(
            "status IN ('queued', 'sending', 'sent', 'suppressed', 'failed', 'uncertain')",
            name="ck_county_follow_email_delivery_status",
        ),
        CheckConstraint("attempts BETWEEN 0 AND 3", name="ck_county_follow_email_delivery_attempts"),
    )

    id = Column(BigInteger, Identity(), primary_key=True)
    publication_id = Column(BigInteger, ForeignKey("county_follow_publications.id", ondelete="CASCADE"), nullable=False)
    preference_id = Column(BigInteger, ForeignKey("county_follow_email_preferences.id", ondelete="CASCADE"), nullable=False)
    consented_at = Column(DateTime(timezone=True), nullable=False)
    status = Column(String(16), nullable=False)
    attempts = Column(Integer, nullable=False)
    available_at = Column(DateTime(timezone=True), nullable=False)
    claim = Column(UUID(as_uuid=True))
    last_result = Column(String(48))


class CountyFollowErasureHold(Base):
    """A durable fence until Auth deletion is proved and county data is gone."""

    __tablename__ = "county_follow_erasure_holds"

    account_id = Column(UUID(as_uuid=True), primary_key=True)
    requested_at = Column(DateTime(timezone=True), nullable=False)
