"""Store stable process-route instance keys and reviewable route drafts."""
from alembic import op
import sqlalchemy as sa

revision = "0007"
down_revision = "0006"
branch_labels = depends_on = None


def upgrade():
    op.add_column("project_assignments", sa.Column("route_key", sa.String(80), nullable=True))
    op.create_table(
        "process_route_drafts",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("project_id", sa.Integer, sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("source_revision", sa.Integer, nullable=False),
        sa.Column("definition", sa.JSON, nullable=False),
        sa.Column("preview", sa.JSON, nullable=False),
        sa.Column("modifier", sa.String(80), nullable=False),
        sa.Column("created_at", sa.String(40), nullable=False),
        sa.Column("applied_revision", sa.Integer, nullable=True),
    )
    op.create_index("ix_process_route_drafts_project_id", "process_route_drafts", ["project_id"])


def downgrade():
    op.drop_table("process_route_drafts")
    op.drop_column("project_assignments", "route_key")
