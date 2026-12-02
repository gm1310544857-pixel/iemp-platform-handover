from decimal import Decimal
import json

from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import ROOT
from .models import Category, Operation, Project, SeedRun
from .projects import snapshot, write_graph
from .resource_codes import is_robot_code, numbered_kind

SEED_PATH = ROOT / "reference/standard_time_v1_seed.json"

def load_seed(engine, path=SEED_PATH):
    data = json.loads(path.read_text(encoding="utf-8-sig"), parse_float=Decimal)
    sample = data["sampleProject"]
    identifier = f'{data.get("sourceWorkbook", "standard-time")}|{sample["projectCode"]}'
    with Session(engine) as db, db.begin():
        if db.get(SeedRun, identifier) is not None:
            return
        db.add(SeedRun(identifier=identifier))
        categories = {row.code: row for row in db.scalars(select(Category))}
        for item in data["categories"]:
            if item["code"] not in categories:
                category = Category(code=item["code"], name=item["displayName"], sort_order=item["sortOrder"])
                categories[category.code] = category
                db.add(category)
        db.flush()
        operations = {row.code: row for row in db.scalars(select(Operation))}
        for item in data["standardOperations"]:
            if item["operationCode"] not in operations:
                op = Operation(
                    code=item["operationCode"], name=item["operationName"],
                    category_id=categories[item["category"]].id,
                    seconds=item["finalStandardTimeSeconds"], remark=item["remark"],
                    active=item["status"] == "ACTIVE",
                    legacy_resource_type=item.get("resourceType", "UNSPECIFIED"),
                )
                operations[op.code] = op
                db.add(op)
        db.flush()
        if db.scalar(select(Project.id).where(Project.code == sample["projectCode"])) is not None:
            return
        project = Project(code=sample["projectCode"], name=sample["projectName"],
                          target_ct=Decimal(sample["targetCTSeconds"]))
        db.add(project)
        db.flush()
        resources = {}
        rows = []
        reserved = {item["resourceCode"].upper() for item in sample["assignments"]}
        mapped = {}
        for item in sample["assignments"]:
            original_code = item["resourceCode"]
            if is_robot_code(original_code) and original_code not in mapped:
                number = 1
                while f"M{number}" in reserved:
                    number += 1
                mapped[original_code] = f"M{number}"
                reserved.add(mapped[original_code])
            code = mapped.get(original_code, original_code)
            resources[code] = numbered_kind(code) or "OPERATOR"
            op = operations[item["operationCode"]]
            row = snapshot(op, categories[item["category"]])
            row.update(name=item["operationName"], seconds=Decimal(item["standardTimeSecondsSnapshot"]),
                       operation_version=1,
                       station=item["stationCode"], resource=code, sequence=item["sequence"])
            rows.append(row)
        write_graph(db, project, sample["stations"],
                    [dict(code=code, resource_type=kind) for code, kind in resources.items()], rows, "系统初始化")

