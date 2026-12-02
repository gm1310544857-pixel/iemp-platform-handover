"""Persist line balance optimization runs and candidate drafts."""

from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "optimization_runs",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("project_id", sa.Integer, sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("source_revision", sa.Integer, nullable=False),
        sa.Column("source_hash", sa.String(64), nullable=False),
        sa.Column("snapshot", sa.JSON, nullable=False),
        sa.Column("settings", sa.JSON, nullable=False),
        sa.Column("output", sa.JSON),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("modifier", sa.String(80), nullable=False),
        sa.Column("started_at", sa.String(40), nullable=False),
        sa.Column("completed_at", sa.String(40)),
    )
    op.create_index("ix_optimization_runs_project_id", "optimization_runs", ["project_id"])
    op.create_table(
        "optimization_drafts",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("run_id", sa.String(32), sa.ForeignKey("optimization_runs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("candidate_id", sa.Integer, nullable=False),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("modifier", sa.String(80), nullable=False),
        sa.Column("timestamp", sa.String(40), nullable=False),
        sa.Column("applied_revision", sa.Integer),
    )
    op.create_index("ix_optimization_drafts_run_id", "optimization_drafts", ["run_id"])


def downgrade():
    op.drop_table("optimization_drafts")
    op.drop_table("optimization_runs")
