from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

ACTIVE_ASSIGNMENT_STATUSES = {"assigned", "accepted", "in_progress"}


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    user_id: Mapped[int] = mapped_column(primary_key=True)
    full_name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    phone: Mapped[str | None] = mapped_column(String(32), nullable=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(20), default="citizen", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    reports: Mapped[list["PotholeReport"]] = relationship(back_populates="citizen")


class Facility(Base):
    __tablename__ = "facilities"

    facility_id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(180), index=True)
    facility_type: Mapped[str] = mapped_column(String(50), index=True)
    address: Mapped[str | None] = mapped_column(String(300), nullable=True)
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    external_id: Mapped[str | None] = mapped_column(String(100), unique=True, nullable=True)


class SeverityRule(Base):
    __tablename__ = "severity_rules"
    __table_args__ = (UniqueConstraint("facility_type", name="uq_severity_facility_type"),)

    rule_id: Mapped[int] = mapped_column(primary_key=True)
    facility_type: Mapped[str] = mapped_column(String(50))
    weight: Mapped[float] = mapped_column(Float, default=1.0)
    max_distance_m: Mapped[float] = mapped_column(Float, default=500.0)


class Authority(Base):
    __tablename__ = "authorities"

    authority_id: Mapped[int] = mapped_column(primary_key=True)
    authority_name: Mapped[str] = mapped_column(String(180), index=True)
    authority_type: Mapped[str] = mapped_column(String(80))
    email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    jurisdiction: Mapped[str | None] = mapped_column(String(300), nullable=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)

    assignments: Mapped[list["AuthorityAssignment"]] = relationship(back_populates="authority")


class PotholeReport(Base):
    __tablename__ = "pothole_reports"

    report_id: Mapped[int] = mapped_column(primary_key=True)
    citizen_id: Mapped[int] = mapped_column(ForeignKey("users.user_id", ondelete="RESTRICT"), index=True)
    description: Mapped[str] = mapped_column(Text)
    latitude: Mapped[float] = mapped_column(Float, index=True)
    longitude: Mapped[float] = mapped_column(Float, index=True)
    address: Mapped[str | None] = mapped_column(String(400), nullable=True)
    priority_score: Mapped[float] = mapped_column(Float, default=0.0)
    priority_level: Mapped[str] = mapped_column(String(20), default="Minor", index=True)
    status: Mapped[str] = mapped_column(String(30), default="reported", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    citizen: Mapped[User] = relationship(back_populates="reports")
    images: Mapped[list["ReportImage"]] = relationship(back_populates="report", cascade="all, delete-orphan")
    history: Mapped[list["StatusHistory"]] = relationship(back_populates="report", cascade="all, delete-orphan", order_by="StatusHistory.changed_at")
    assignments: Mapped[list["AuthorityAssignment"]] = relationship(
        back_populates="report", cascade="all, delete-orphan", order_by="AuthorityAssignment.assignment_id"
    )


class ReportImage(Base):
    __tablename__ = "report_images"

    image_id: Mapped[int] = mapped_column(primary_key=True)
    report_id: Mapped[int] = mapped_column(ForeignKey("pothole_reports.report_id", ondelete="CASCADE"), index=True)
    image_path: Mapped[str] = mapped_column(String(500))
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    report: Mapped[PotholeReport] = relationship(back_populates="images")


class StatusHistory(Base):
    __tablename__ = "status_history"

    history_id: Mapped[int] = mapped_column(primary_key=True)
    report_id: Mapped[int] = mapped_column(ForeignKey("pothole_reports.report_id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(30))
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    changed_by: Mapped[int | None] = mapped_column(ForeignKey("users.user_id", ondelete="SET NULL"), nullable=True)
    note: Mapped[str | None] = mapped_column(String(500), nullable=True)

    report: Mapped[PotholeReport] = relationship(back_populates="history")


class AuthorityAssignment(Base):
    __tablename__ = "authority_assignments"

    assignment_id: Mapped[int] = mapped_column(primary_key=True)
    report_id: Mapped[int] = mapped_column(ForeignKey("pothole_reports.report_id", ondelete="CASCADE"), index=True)
    authority_id: Mapped[int] = mapped_column(ForeignKey("authorities.authority_id", ondelete="RESTRICT"), index=True)
    assigned_by: Mapped[int | None] = mapped_column(ForeignKey("users.user_id", ondelete="SET NULL"), nullable=True)
    assigned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    assignment_status: Mapped[str] = mapped_column(String(30), default="assigned")

    report: Mapped[PotholeReport] = relationship(back_populates="assignments")
    authority: Mapped[Authority] = relationship(back_populates="assignments")
    evidence: Mapped[list["RepairEvidence"]] = relationship(back_populates="assignment", cascade="all, delete-orphan")


class RepairEvidence(Base):
    __tablename__ = "repair_evidence"

    evidence_id: Mapped[int] = mapped_column(primary_key=True)
    assignment_id: Mapped[int] = mapped_column(ForeignKey("authority_assignments.assignment_id", ondelete="CASCADE"), index=True)
    filepath: Mapped[str] = mapped_column(String(500))
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    assignment: Mapped[AuthorityAssignment] = relationship(back_populates="evidence")
