from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import JSON, CheckConstraint, ForeignKey, ForeignKeyConstraint, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from .db import Base, Seconds

def timestamp():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")

DEFAULT_USER_MODULES = ["standard-time", "packaging", "training", "quotation"]

class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(80), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    password_plain: Mapped[str] = mapped_column(String(256), default="")
    role: Mapped[str] = mapped_column(String(10))
    active: Mapped[bool] = mapped_column(default=True)
    modules: Mapped[list[str] | None] = mapped_column(JSON, default=lambda: list(DEFAULT_USER_MODULES))
    __table_args__ = (CheckConstraint("role IN ('ADMIN','READER')", name="user_role"),)

class LoginSession(Base):
    __tablename__ = "login_sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    expires_at: Mapped[int] = mapped_column(index=True)

class Category(Base):
    __tablename__ = "operation_categories"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(80), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    sort_order: Mapped[int] = mapped_column(default=0)
    active: Mapped[bool] = mapped_column(default=True)

class Operation(Base):
    __tablename__ = "standard_operations"
    id: Mapped[int] = mapped_column(primary_key=True)
    category_id: Mapped[int] = mapped_column(ForeignKey("operation_categories.id"), index=True)
    code: Mapped[str] = mapped_column(String(160), unique=True)
    name: Mapped[str] = mapped_column(String(300))
    name_zh: Mapped[str] = mapped_column(String(300), default="")
    legacy_resource_type: Mapped[str] = mapped_column("resource_type", String(16), default="UNSPECIFIED")
    seconds: Mapped[Decimal] = mapped_column(Seconds())
    remark: Mapped[str] = mapped_column(Text, default="")
    active: Mapped[bool] = mapped_column(default=True)
    version: Mapped[int] = mapped_column(default=1)
    created_at: Mapped[str] = mapped_column(String(40), default=timestamp)
    updated_at: Mapped[str] = mapped_column(String(40), default=timestamp, onupdate=timestamp)
    __mapper_args__ = {"version_id_col": version}
    __table_args__ = (
        CheckConstraint("seconds > 0", name="operation_positive_seconds"),
        CheckConstraint("resource_type IN ('OPERATOR','MACHINE','UNSPECIFIED')", name="operation_resource_type"),
    )

class AuditLog(Base):
    __tablename__ = "standard_operation_audit_logs"
    id: Mapped[int] = mapped_column(primary_key=True)
    operation_id: Mapped[int] = mapped_column(ForeignKey("standard_operations.id"), index=True)
    field: Mapped[str] = mapped_column(String(40))
    old_value: Mapped[str] = mapped_column(Text)
    new_value: Mapped[str] = mapped_column(Text)
    modifier: Mapped[str] = mapped_column(String(80))
    reason: Mapped[str] = mapped_column(Text, default="")
    timestamp: Mapped[str] = mapped_column(String(40), default=timestamp)

class Project(Base):
    __tablename__ = "projects"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(80), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    model: Mapped[str] = mapped_column(String(160), default="")
    target_ct: Mapped[Decimal] = mapped_column(Seconds())
    remark: Mapped[str] = mapped_column(Text, default="")
    archived: Mapped[bool] = mapped_column(default=False)
    revision: Mapped[int] = mapped_column(default=1)
    source_project_id: Mapped[int | None] = mapped_column(ForeignKey("projects.id"))
    owner_username: Mapped[str] = mapped_column(String(80), default="admin")
    created_at: Mapped[str] = mapped_column(String(40), default=timestamp)
    updated_at: Mapped[str] = mapped_column(String(40), default=timestamp, onupdate=timestamp)
    __mapper_args__ = {"version_id_col": revision}
    __table_args__ = (CheckConstraint("target_ct > 0", name="project_positive_target"),)

class PackagingPlan(Base):
    __tablename__ = "packaging_plans"
    id: Mapped[int] = mapped_column(primary_key=True)
    module: Mapped[str] = mapped_column(String(16), index=True)
    name: Mapped[str] = mapped_column(String(160))
    code: Mapped[str] = mapped_column(String(80), default="")
    archived: Mapped[bool] = mapped_column(default=False)
    revision: Mapped[int] = mapped_column(default=1)
    version: Mapped[int] = mapped_column(default=1)
    owner_username: Mapped[str] = mapped_column(String(80), default="admin")
    updated_at: Mapped[str] = mapped_column(String(40), default=timestamp, onupdate=timestamp)
    __mapper_args__ = {"version_id_col": version}

class PackagingPlanVersion(Base):
    __tablename__ = "packaging_plan_versions"
    plan_id: Mapped[int] = mapped_column(ForeignKey("packaging_plans.id", ondelete="CASCADE"), primary_key=True)
    revision: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    code: Mapped[str] = mapped_column(String(80))
    snapshot: Mapped[dict] = mapped_column(JSON)
    modifier: Mapped[str] = mapped_column(String(80))
    created_at: Mapped[str] = mapped_column(String(40), default=timestamp)

class Station(Base):
    __tablename__ = "project_stations"
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True)
    code: Mapped[str] = mapped_column(String(80), primary_key=True)
    sort_order: Mapped[int]

    name: Mapped[str] = mapped_column(String(160), default="")
    physical_location: Mapped[str] = mapped_column(String(160), default="")
    active: Mapped[bool] = mapped_column(default=True)
    layout: Mapped[dict] = mapped_column(JSON, default=dict)

class Resource(Base):
    __tablename__ = "project_resources"
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True)
    code: Mapped[str] = mapped_column(String(80), primary_key=True)
    resource_type: Mapped[str] = mapped_column(String(16))
    sort_order: Mapped[int]
    __table_args__ = (CheckConstraint("resource_type IN ('OPERATOR','MACHINE')", name="project_resource_type"),)

class Assignment(Base):
    __tablename__ = "project_assignments"
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    station: Mapped[str] = mapped_column(String(80))
    resource: Mapped[str] = mapped_column(String(80))
    operation_id: Mapped[int] = mapped_column(ForeignKey("standard_operations.id"), index=True)
    sequence: Mapped[int]
    code: Mapped[str] = mapped_column(String(160))
    name: Mapped[str] = mapped_column(String(300))
    category: Mapped[str] = mapped_column(String(80))
    legacy_resource_type: Mapped[str] = mapped_column("resource_type", String(16), default="UNSPECIFIED")
    seconds: Mapped[Decimal] = mapped_column(Seconds())
    operation_version: Mapped[int]
    route_key: Mapped[str | None] = mapped_column(String(80), nullable=True)
    phases: Mapped[list | None] = mapped_column(JSON, nullable=True)
    predecessors: Mapped[list[int] | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    __table_args__ = (
        ForeignKeyConstraint(["project_id", "station"], ["project_stations.project_id", "project_stations.code"]),
        ForeignKeyConstraint(["project_id", "resource"], ["project_resources.project_id", "project_resources.code"]),
        CheckConstraint("seconds > 0", name="assignment_positive_seconds"),
    )

class ProjectVersion(Base):
    __tablename__ = "project_versions"
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    revision: Mapped[int]
    configuration: Mapped[dict] = mapped_column(JSON)
    result: Mapped[dict] = mapped_column(JSON)
    modifier: Mapped[str] = mapped_column(String(80))
    timestamp: Mapped[str] = mapped_column(String(40), default=timestamp)
    __table_args__ = (UniqueConstraint("project_id", "revision"),)

class ConfigurationPlan(Base):
    __tablename__ = "configuration_plans"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    source_project_code: Mapped[str] = mapped_column(String(80))
    source_revision: Mapped[int]
    snapshot: Mapped[dict] = mapped_column(JSON)
    owner_username: Mapped[str] = mapped_column(String(80), default="admin")
    created_at: Mapped[str] = mapped_column(String(40), default=timestamp)

class ProjectOperationReference(Base):
    __tablename__ = "project_operation_references"
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True)
    operation_id: Mapped[int] = mapped_column(ForeignKey("standard_operations.id"), primary_key=True, index=True)

class SeedRun(Base):
    __tablename__ = "seed_runs"
    identifier: Mapped[str] = mapped_column(String(300), primary_key=True)


class OptimizationRun(Base):
    __tablename__ = "optimization_runs"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    source_revision: Mapped[int]
    source_hash: Mapped[str] = mapped_column(String(64))
    snapshot: Mapped[dict] = mapped_column(JSON)
    settings: Mapped[dict] = mapped_column(JSON)
    output: Mapped[dict | None] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String(24))
    modifier: Mapped[str] = mapped_column(String(80))
    started_at: Mapped[str] = mapped_column(String(40), default=timestamp)
    completed_at: Mapped[str | None] = mapped_column(String(40))


class OptimizationDraft(Base):
    __tablename__ = "optimization_drafts"
    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[str] = mapped_column(ForeignKey("optimization_runs.id", ondelete="CASCADE"), index=True)
    candidate_id: Mapped[int]
    name: Mapped[str] = mapped_column(String(160))
    modifier: Mapped[str] = mapped_column(String(80))
    timestamp: Mapped[str] = mapped_column(String(40), default=timestamp)
    applied_revision: Mapped[int | None]


class BalanceTemplate(Base):
    __tablename__ = "balance_templates"
    category_id: Mapped[int] = mapped_column(ForeignKey("operation_categories.id", ondelete="CASCADE"), primary_key=True)
    revision: Mapped[int] = mapped_column(default=1)
    rules: Mapped[dict] = mapped_column(JSON)
    modifier: Mapped[str] = mapped_column(String(80))
    updated_at: Mapped[str] = mapped_column(String(40), default=timestamp, onupdate=timestamp)
    __mapper_args__ = {"version_id_col": revision}


class ProcessRouteDraft(Base):
    __tablename__ = "process_route_drafts"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    source_revision: Mapped[int]
    definition: Mapped[dict] = mapped_column(JSON)
    preview: Mapped[dict] = mapped_column(JSON)
    modifier: Mapped[str] = mapped_column(String(80))
    created_at: Mapped[str] = mapped_column(String(40), default=timestamp)
    applied_revision: Mapped[int | None]
