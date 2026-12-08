"""Add user data ownership, module permissions, and admin password visibility."""
import json

from alembic import op
import sqlalchemy as sa

revision = "0010"
down_revision = "0009"
branch_labels = depends_on = None

DEFAULT_MODULES_JSON = json.dumps(["standard-time", "packaging", "training", "quotation"])


def upgrade():
    op.add_column("users", sa.Column("password_plain", sa.String(256), nullable=False, server_default=""))
    op.add_column("users", sa.Column("modules", sa.JSON, nullable=True))

    op.add_column("projects", sa.Column("owner_username", sa.String(80), nullable=False, server_default="admin"))
    op.add_column("configuration_plans", sa.Column("owner_username", sa.String(80), nullable=False, server_default="admin"))
    op.add_column("packaging_plans", sa.Column("owner_username", sa.String(80), nullable=False, server_default="admin"))

    bind = op.get_bind()
    bind.execute(sa.text("UPDATE users SET modules = :modules WHERE modules IS NULL"), {"modules": DEFAULT_MODULES_JSON})
    admin_name = bind.execute(
        sa.text("SELECT username FROM users WHERE role = 'ADMIN' ORDER BY id ASC LIMIT 1")
    ).scalar()
    if admin_name:
        for table in ("projects", "configuration_plans", "packaging_plans"):
            bind.execute(
                sa.text(f"UPDATE {table} SET owner_username = :owner WHERE owner_username = '' OR owner_username = 'admin'"),
                {"owner": admin_name},
            )


def downgrade():
    for table in ("packaging_plans", "configuration_plans", "projects"):
        op.drop_column(table, "owner_username")
    op.drop_column("users", "modules")
    op.drop_column("users", "password_plain")
