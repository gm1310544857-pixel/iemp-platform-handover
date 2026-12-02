"""Add saved packaging plans and their snapshots."""
from alembic import op
import sqlalchemy as sa

revision = "0008"
down_revision = "0007"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "packaging_plans",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("module", sa.String(16), nullable=False),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("code", sa.String(80), nullable=False),
        sa.Column("archived", sa.Boolean, nullable=False),
        sa.Column("revision", sa.Integer, nullable=False),
        sa.Column("version", sa.Integer, nullable=False),
        sa.Column("updated_at", sa.String(40), nullable=False),
        sqlite_autoincrement=True,
    )
    op.create_index("ix_packaging_plans_module", "packaging_plans", ["module"])
    op.create_table(
        "packaging_plan_versions",
        sa.Column("plan_id", sa.Integer, sa.ForeignKey("packaging_plans.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("revision", sa.Integer, primary_key=True),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("code", sa.String(80), nullable=False),
        sa.Column("snapshot", sa.JSON, nullable=False),
        sa.Column("modifier", sa.String(80), nullable=False),
        sa.Column("created_at", sa.String(40), nullable=False),
    )


def downgrade():
    op.drop_table("packaging_plan_versions")
    op.drop_table("packaging_plans")
