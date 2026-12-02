"""Track station activation, physical layout, and combined-time phases."""
from alembic import op
import sqlalchemy as sa

revision = "0006"
down_revision = "0005"
branch_labels = depends_on = None

def upgrade():
    op.add_column("project_stations", sa.Column("name", sa.String(160), nullable=False, server_default=""))
    op.add_column("project_stations", sa.Column("physical_location", sa.String(160), nullable=False, server_default=""))
    op.add_column("project_stations", sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.add_column("project_stations", sa.Column("layout", sa.JSON(), nullable=False, server_default="{}"))
    op.add_column("project_assignments", sa.Column("phases", sa.JSON(), nullable=True))

def downgrade():
    op.drop_column("project_assignments", "phases")
    for column in ("layout", "active", "physical_location", "name"):
        op.drop_column("project_stations", column)
