from alembic import context
from app import models
from app.db import Base, Seconds

connection = context.config.attributes["connection"]

def render_item(kind, item, autogen_context):
    if kind == "type" and isinstance(item, Seconds):
        return "sa.BigInteger()"
    return False

context.configure(connection=connection, target_metadata=Base.metadata, compare_type=True, render_item=render_item)
with context.begin_transaction():
    context.run_migrations()

