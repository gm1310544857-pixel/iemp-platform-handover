"""Persist confirmed predecessors and migrate legacy robot resources."""

from collections import defaultdict
import re

from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

def needs_machine_code(resource):
    code, kind = resource["code"], resource["resource_type"]
    return (code.upper().startswith("RB")
            or kind not in {"OPERATOR", "MACHINE"}
            or (kind == "MACHINE" and bool(re.fullmatch(r"OP\d+", code, re.IGNORECASE))))

def normalize(resource, aliases):
    original = resource["code"]
    code = aliases[original] if needs_machine_code(resource) else original
    kind = "MACHINE" if re.fullmatch(r"M\d+", code, re.IGNORECASE) else resource["resource_type"]
    return {**resource, "code": code, "resource_type": kind}

def upgrade():
    bind = op.get_bind()
    if not any(col["name"] == "predecessors" for col in sa.inspect(bind).get_columns("project_assignments")):
        op.add_column("project_assignments", sa.Column("predecessors", sa.JSON(), nullable=True))

    resources = sa.table("project_resources", sa.column("project_id"), sa.column("code"),
                         sa.column("resource_type"), sa.column("sort_order"))
    assignments = sa.table("project_assignments", sa.column("project_id"), sa.column("resource"))
    versions = sa.table("project_versions", sa.column("id"), sa.column("project_id"),
                        sa.column("configuration", sa.JSON()), sa.column("result", sa.JSON()))
    active = bind.execute(sa.select(resources)).mappings().all()
    history = bind.execute(sa.select(versions)).mappings().all()
    all_resources = defaultdict(list)
    for row in active:
        all_resources[row["project_id"]].append(row)
    for row in history:
        all_resources[row["project_id"]].extend(row["configuration"]["resources"])

    aliases = {}
    for project_id, items in all_resources.items():
        used = {row["code"].upper() for row in items}
        mapping = {}
        number = 1
        for code in sorted({row["code"] for row in items if needs_machine_code(row)}):
            while f"M{number}" in used:
                number += 1
            mapping[code] = f"M{number}"
            used.add(mapping[code])
        aliases[project_id] = mapping

    for row in active:
        project_id, code = row["project_id"], row["code"]
        new = normalize(row, aliases[project_id])
        identity = (resources.c.project_id == project_id) & (resources.c.code == code)
        if new["code"] != code:
            bind.execute(resources.insert().values(**new))
            bind.execute(assignments.update().where(
                assignments.c.project_id == project_id, assignments.c.resource == code
            ).values(resource=new["code"]))
            bind.execute(resources.delete().where(identity))
        elif new["resource_type"] != row["resource_type"]:
            bind.execute(resources.update().where(identity).values(resource_type=new["resource_type"]))

    for row in history:
        config, result = row["configuration"], row["result"]
        old_resources = config["resources"]
        new_resources = [normalize(item, aliases[row["project_id"]]) for item in old_resources]
        if old_resources == new_resources:
            continue
        renamed = {old["code"]: new["code"] for old, new in zip(old_resources, new_resources)
                   if old["code"] != new["code"]}
        for old, new in zip(old_resources, new_resources):
            if old["code"] in renamed:
                new["original_code"] = old["code"]
            if old["resource_type"] != new["resource_type"]:
                new["original_resource_type"] = old["resource_type"]
        config = {**config, "resources": new_resources, "assignments": [
            {**item, "resource": renamed.get(item["resource"], item["resource"])} for item in config["assignments"]
        ]}
        result = dict(result)
        for key in ("operators", "machines"):
            if key in result:
                result[key] = [{**item, "code": renamed.get(item["code"], item["code"])} for item in result[key]]
        for key in ("bottleneck_operators", "bottleneck_machines", "shared_resources"):
            if key in result:
                result[key] = [renamed.get(code, code) for code in result[key]]
        bind.execute(versions.update().where(versions.c.id == row["id"]).values(configuration=config, result=result))

def downgrade():
    raise RuntimeError("执行资源迁移涉及历史编号，请使用升级前数据库备份回退。")

