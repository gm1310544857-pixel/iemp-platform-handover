from decimal import Decimal

import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from sqlalchemy.orm import Session

from app.db import ROOT, make_engine, migrate
from app.models import Assignment, Operation, Project, ProjectVersion, Resource
from app.projects import details, upgrade_saved_results

def test_migrate_robot_references_without_changing_historic_seconds(tmp_path):
    engine = make_engine(f"sqlite:///{(tmp_path / 'legacy.db').as_posix()}")
    config = Config()
    config.set_main_option("script_location", str(ROOT / "backend/migrations"))
    with engine.connect() as conn:
        config.attributes["connection"] = conn
        command.upgrade(config, "0002")
    with engine.begin() as conn:
        metadata = sa.MetaData()
        metadata.reflect(conn)
        def insert(table, **values):
            conn.execute(metadata.tables[table].insert().values(**values))
        insert("operation_categories", id=1, code="A", name="A", sort_order=1, active=True)
        insert("standard_operations", id=1, category_id=1, code="LOAD", name="Load", name_zh="",
               resource_type="OPERATOR", seconds=12456, remark="", active=True, version=1, created_at="", updated_at="")
        project = dict(id=1, code="OLD", name="Old", model="", remark="", archived=False, revision=1,
                       created_at="", updated_at="", source_project_id=None)
        insert("projects", **project, target_ct=90000)
        insert("project_stations", project_id=1, code="ST1", sort_order=1)
        items = [{"code": "M1", "resource_type": "MACHINE"}, {"code": "RB1", "resource_type": "MACHINE"},
                 {"code": "RB2", "resource_type": "ROBOT"}]
        conn.exec_driver_sql("PRAGMA ignore_check_constraints=ON")
        for i, resource in enumerate(items):
            insert("project_resources", project_id=1, sort_order=i, **resource)
        conn.exec_driver_sql("PRAGMA ignore_check_constraints=OFF")
        snapshot = dict(station="ST1", resource="RB1", operation_id=1, code="LOAD", name="Load",
                        category="A", resource_type="OPERATOR", operation_version=1)
        for i, resource in enumerate(("RB1", "RB2"), 1):
            insert("project_assignments", id=i, project_id=1, sequence=i, seconds=12456,
                   **{**snapshot, "resource": resource})
        historical = {**project, "target_ct": "90", "stations": ["ST1"],
                      "resources": [*items, {"code": "M2", "resource_type": "MACHINE"}],
                      "assignments": [{**snapshot, "id": i, "sequence": i, "seconds": "12.456", "resource": resource}
                                      for i, resource in enumerate(("RB1", "RB2"), 1)]}
        result = {"ct": "12.456", "machines": [{"code": "RB1", "workload": "12.456"}]}
        insert("project_versions", project_id=1, revision=1, configuration=historical, result=result, modifier="old", timestamp="")
        insert("project_operation_references", project_id=1, operation_id=1)

    migrate(engine)
    upgrade_saved_results(engine)
    upgrade_saved_results(engine)
    with Session(engine) as db:
        assert db.get(Operation, 1).seconds == Decimal("12.456")
        resources = {row.code: row.resource_type for row in db.scalars(sa.select(Resource))}
        assert resources == {"M1": "MACHINE", "M3": "MACHINE", "M4": "MACHINE"}
        assert [row.resource for row in db.scalars(sa.select(Assignment).order_by(Assignment.sequence))] == ["M3", "M4"]
        old, latest = db.scalars(sa.select(ProjectVersion).order_by(ProjectVersion.revision)).all()
        assert old.result == {"ct": "12.456", "machines": [{"code": "M3", "workload": "12.456"}]}
        assert [row["resource"] for row in old.configuration["assignments"]] == ["M3", "M4"]
        assert old.configuration["resources"][1]["original_code"] == "RB1"
        assert all(row["seconds"] == "12.456" for row in latest.configuration["assignments"])
        result = details(db, db.get(Project, 1))["result"]
        assert Decimal(result["ct"]) == Decimal("12.456")
        assert result["message"] is None
        assert not db.execute(sa.text("PRAGMA foreign_key_check")).all()
    engine.dispose()

