"""Track applied seed datasets and historical project references."""

from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

def upgrade():
    op.create_table("seed_runs", sa.Column("identifier", sa.String(300), primary_key=True))
    references = op.create_table(
        "project_operation_references",
        sa.Column("project_id", sa.Integer(), sa.ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("operation_id", sa.Integer(), sa.ForeignKey("standard_operations.id"), primary_key=True),
    )
    op.create_index("ix_project_operation_references_operation_id", "project_operation_references", ["operation_id"])
    versions = sa.table("project_versions", sa.column("project_id", sa.Integer()), sa.column("configuration", sa.JSON()))
    pairs = {
        (project_id, row["operation_id"])
        for project_id, configuration in op.get_bind().execute(sa.select(versions))
        for row in configuration["assignments"]
    }
    if pairs:
        op.bulk_insert(references, [dict(project_id=project, operation_id=operation) for project, operation in sorted(pairs)])

def downgrade():
    op.drop_table("project_operation_references")
    op.drop_table("seed_runs")

