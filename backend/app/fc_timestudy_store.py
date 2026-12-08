from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .db import ROOT
from .fc_timestudy_solver import (
    FC_STANDARD_OPERATIONS,
    FcAuxParams,
    FcOptimizationFlags,
    FcSolveRequest,
    get_presets,
    solve_fc_timestudy,
)

DB_PATH = ROOT / "data" / "fc_timestudy.db"


def _now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), timeout=10)
    conn.row_factory = sqlite3.Row
    return conn


def init_fc_db() -> None:
    with _connect() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS fc_catalog_ops (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                code TEXT UNIQUE NOT NULL,
                group_name TEXT NOT NULL,
                station TEXT NOT NULL DEFAULT 'Finishing Machine',
                name TEXT NOT NULL,
                cn_name TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'cutting',
                unit_type TEXT NOT NULL DEFAULT 'Standard',
                time_s REAL NOT NULL,
                default_load_s REAL NOT NULL DEFAULT 0,
                default_feed_mode TEXT NOT NULL DEFAULT 'none',
                comments TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS fc_projects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                code TEXT NOT NULL DEFAULT '',
                name TEXT NOT NULL,
                plant TEXT NOT NULL DEFAULT 'Ranipet',
                line_type TEXT NOT NULL DEFAULT 'linear',
                target_ct REAL NOT NULL DEFAULT 60.0,
                max_operators INTEGER NOT NULL DEFAULT 2,
                max_workload_pct REAL NOT NULL DEFAULT 90.0,
                target_add_value_pct REAL NOT NULL DEFAULT 80.0,
                max_stations INTEGER NOT NULL DEFAULT 6,
                operations_json TEXT NOT NULL,
                aux_json TEXT NOT NULL,
                applied_plan_json TEXT,
                revision INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            """
        )

        # 首次启动灌入 30 条内置标准定额
        cnt = conn.execute("SELECT COUNT(*) FROM fc_catalog_ops").fetchone()[0]
        if cnt == 0:
            now = _now_iso()
            for item in FC_STANDARD_OPERATIONS:
                grp = item["group"]
                if grp == "切孔加工":
                    cat, load_s, feed = "cutting", 0.0, "none"
                elif grp == "焊接加工":
                    cat = "cpw" if item["time_s"] >= 40 else "npw"
                    load_s = 4.0 if cat == "cpw" else 3.0
                    feed = "manual"
                else:
                    cat, load_s, feed = "inset", 2.0, "manual"
                conn.execute(
                    """
                    INSERT INTO fc_catalog_ops
                    (code, group_name, station, name, cn_name, category, unit_type, time_s, default_load_s, default_feed_mode, comments, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        item["code"],
                        grp,
                        item["station"],
                        item["name"],
                        item["cn_name"],
                        cat,
                        item["name"].split(" ")[0],
                        item["time_s"],
                        load_s,
                        feed,
                        item["comments"],
                        now,
                    ),
                )

        # 首次启动创建 1 个基于 AI4I 模板的初始示例项目（用户可随时删除或新建空白项目）
        proj_cnt = conn.execute("SELECT COUNT(*) FROM fc_projects").fetchone()[0]
        if proj_cnt == 0:
            preset = get_presets()[0]["payload"]
            req = FcSolveRequest(**preset)
            solved = solve_fc_timestudy(req)
            now = _now_iso()
            conn.execute(
                """
                INSERT INTO fc_projects
                (code, name, plant, line_type, target_ct, max_operators, max_workload_pct, target_add_value_pct,
                 max_stations, operations_json, aux_json, applied_plan_json, revision, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                """,
                (
                    "AI4I-FC-60",
                    "AI4I 线性精加工示例（60 UPH）",
                    preset["plant"],
                    preset["line_type"],
                    preset["target_ct"],
                    preset["max_operators"],
                    preset["max_workload_pct"],
                    preset["target_add_value_pct"],
                    preset["max_stations"],
                    json.dumps(preset["operations"], ensure_ascii=False),
                    json.dumps(preset["aux"], ensure_ascii=False),
                    json.dumps(solved["primary"], ensure_ascii=False),
                    now,
                    now,
                ),
            )
        conn.commit()


# ==============================================================================
# Catalog CRUD
# ==============================================================================
def list_catalog() -> list[dict[str, Any]]:
    init_fc_db()
    with _connect() as conn:
        rows = conn.execute("SELECT * FROM fc_catalog_ops ORDER BY id ASC").fetchall()
        return [dict(r) for r in rows]


def create_catalog_op(data: dict[str, Any]) -> dict[str, Any]:
    init_fc_db()
    now = _now_iso()
    with _connect() as conn:
        cur = conn.execute(
            """
            INSERT INTO fc_catalog_ops
            (code, group_name, station, name, cn_name, category, unit_type, time_s, default_load_s, default_feed_mode, comments, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                data["code"].strip(),
                data.get("group_name", "焊接加工"),
                data.get("station", "Finishing Machine"),
                data["name"].strip(),
                data["cn_name"].strip(),
                data.get("category", "npw"),
                data.get("unit_type", "Standard"),
                float(data["time_s"]),
                float(data.get("default_load_s", 0.0)),
                data.get("default_feed_mode", "none"),
                data.get("comments", ""),
                now,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM fc_catalog_ops WHERE id = ?", (cur.lastrowid,)).fetchone()
        return dict(row)


def update_catalog_op(op_id: int, data: dict[str, Any]) -> dict[str, Any] | None:
    init_fc_db()
    now = _now_iso()
    with _connect() as conn:
        existing = conn.execute("SELECT * FROM fc_catalog_ops WHERE id = ?", (op_id,)).fetchone()
        if not existing:
            return None
        conn.execute(
            """
            UPDATE fc_catalog_ops
            SET code=?, group_name=?, station=?, name=?, cn_name=?, category=?, unit_type=?,
                time_s=?, default_load_s=?, default_feed_mode=?, comments=?, updated_at=?
            WHERE id=?
            """,
            (
                data.get("code", existing["code"]).strip(),
                data.get("group_name", existing["group_name"]),
                data.get("station", existing["station"]),
                data.get("name", existing["name"]).strip(),
                data.get("cn_name", existing["cn_name"]).strip(),
                data.get("category", existing["category"]),
                data.get("unit_type", existing["unit_type"]),
                float(data.get("time_s", existing["time_s"])),
                float(data.get("default_load_s", existing["default_load_s"])),
                data.get("default_feed_mode", existing["default_feed_mode"]),
                data.get("comments", existing["comments"]),
                now,
                op_id,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM fc_catalog_ops WHERE id = ?", (op_id,)).fetchone()
        return dict(row)


def delete_catalog_op(op_id: int) -> bool:
    init_fc_db()
    with _connect() as conn:
        cur = conn.execute("DELETE FROM fc_catalog_ops WHERE id = ?", (op_id,))
        conn.commit()
        return cur.rowcount > 0


# ==============================================================================
# Projects CRUD
# ==============================================================================
def _project_summary_from_row(row: sqlite3.Row) -> dict[str, Any]:
    ops = json.loads(row["operations_json"])
    applied = json.loads(row["applied_plan_json"]) if row["applied_plan_json"] else None
    summary = applied["summary"] if applied else None
    return {
        "id": row["id"],
        "code": row["code"],
        "name": row["name"],
        "plant": row["plant"],
        "line_type": row["line_type"],
        "target_ct": row["target_ct"],
        "max_operators": row["max_operators"],
        "max_workload_pct": row["max_workload_pct"],
        "target_add_value_pct": row["target_add_value_pct"],
        "max_stations": row["max_stations"],
        "operation_count": len(ops),
        "revision": row["revision"],
        "updated_at": row["updated_at"],
        "created_at": row["created_at"],
        "has_plan": applied is not None,
        "line_actual_ct_s": summary["line_actual_ct_s"] if summary else None,
        "actual_uph": summary["actual_uph"] if summary else None,
        "actual_operators": summary["actual_operators"] if summary else None,
        "physical_station_count": summary["physical_station_count"] if summary else None,
        "max_workload_pct_actual": summary["max_workload_pct"] if summary else None,
        "overall_feasible": summary["overall_feasible"] if summary else None,
    }


def _project_detail_from_row(row: sqlite3.Row) -> dict[str, Any]:
    return {
        **_project_summary_from_row(row),
        "operations": json.loads(row["operations_json"]),
        "aux": json.loads(row["aux_json"]),
        "applied_plan": json.loads(row["applied_plan_json"]) if row["applied_plan_json"] else None,
    }


def list_projects() -> list[dict[str, Any]]:
    init_fc_db()
    with _connect() as conn:
        rows = conn.execute("SELECT * FROM fc_projects ORDER BY updated_at DESC, id DESC").fetchall()
        return [_project_summary_from_row(r) for r in rows]


def get_project(project_id: int) -> dict[str, Any] | None:
    init_fc_db()
    with _connect() as conn:
        row = conn.execute("SELECT * FROM fc_projects WHERE id = ?", (project_id,)).fetchone()
        return _project_detail_from_row(row) if row else None


def build_ops_from_wizard(counts: dict[str, int]) -> list[dict[str, Any]]:
    """按工艺类别数量快速生成干净的新项目工艺清单，自动连好先切后焊前置关系。"""
    ops: list[dict[str, Any]] = []
    oid = 1

    fsu_n = max(0, int(counts.get("fsu", 0)))
    for k in range(1, fsu_n + 1):
        ops.append({
            "id": oid,
            "name": f"FSU Cutting {k}# (油泵大口)" if fsu_n > 1 else "FSU Cutting (油泵大口)",
            "category": "cutting", "unit_type": "FSU", "side": "Top",
            "process_time": 15, "load_time": 0, "feed_mode": "none",
            "predecessors": [], "slider_group": f"fsu_slider_{k}", "conflict_group": None,
            "slider_in_time": 4, "slider_out_time": 4,
        })
        oid += 1

    notch_n = max(0, int(counts.get("notching", 0)))
    for k in range(1, notch_n + 1):
        ops.append({
            "id": oid,
            "name": f"Notching Cutting {k}# (防错缺口)" if notch_n > 1 else "Notching Cutting (防错缺口)",
            "category": "cutting", "unit_type": "Notching", "side": "Top",
            "process_time": 10, "load_time": 0, "feed_mode": "none",
            "predecessors": [], "slider_group": "notching_slider", "conflict_group": "top_cut_zone",
            "slider_in_time": 3, "slider_out_time": 3,
        })
        oid += 1

    # 穿孔阀门/支架配对（自动先切孔后 CPW 焊接）
    valve_pairs = max(0, int(counts.get("cpw_manual_pairs", 0)))
    baffle_pairs = max(0, int(counts.get("cpw_bowl_pairs", 0)))
    cut_ids_manual: list[int] = []
    for k in range(1, valve_pairs + 1):
        ops.append({
            "id": oid,
            "name": f"Valve Cutting {k}# (阀门开孔)",
            "category": "cutting", "unit_type": "Punching pin", "side": "Top",
            "process_time": 10, "load_time": 0, "feed_mode": "none",
            "predecessors": [], "slider_group": "cut_unit_slider", "conflict_group": "top_cut_zone",
            "slider_in_time": 4, "slider_out_time": 4,
        })
        cut_ids_manual.append(oid)
        oid += 1

    cut_ids_bowl: list[int] = []
    for k in range(1, baffle_pairs + 1):
        ops.append({
            "id": oid,
            "name": f"Baffle Cutting {k}# (支架开孔)",
            "category": "cutting", "unit_type": "Cylinder knife", "side": "Top",
            "process_time": 10, "load_time": 0, "feed_mode": "none",
            "predecessors": [], "slider_group": "cut_unit_slider", "conflict_group": "top_cut_zone",
            "slider_in_time": 4, "slider_out_time": 4,
        })
        cut_ids_bowl.append(oid)
        oid += 1

    for idx, cid in enumerate(cut_ids_manual, start=1):
        ops.append({
            "id": oid,
            "name": f"Valve CPW Welding {idx}# (穿孔大件焊)",
            "category": "cpw", "unit_type": "CPW", "side": "Top",
            "process_time": 50, "load_time": 4, "feed_mode": "manual",
            "predecessors": [cid], "slider_group": "valve_cpw", "conflict_group": None,
            "slider_in_time": 0, "slider_out_time": 0,
        })
        oid += 1

    for idx, cid in enumerate(cut_ids_bowl, start=1):
        ops.append({
            "id": oid,
            "name": f"Baffle CPW Welding {idx}# (自动供料大件焊)",
            "category": "cpw", "unit_type": "CPW", "side": "Top",
            "process_time": 50, "load_time": 0, "feed_mode": "bowl_feeder",
            "predecessors": [cid], "slider_group": "baffle_cpw", "conflict_group": None,
            "slider_in_time": 0, "slider_out_time": 0,
        })
        oid += 1

    npw_n = max(0, int(counts.get("npw_small", 0)))
    for k in range(1, npw_n + 1):
        ops.append({
            "id": oid,
            "name": f"NPW Boss/Clip {k}# (表面小件焊)",
            "category": "npw", "unit_type": "NPW-SC", "side": "Bottom",
            "process_time": 25, "load_time": 3, "feed_mode": "manual",
            "predecessors": [], "slider_group": None, "conflict_group": None,
            "slider_in_time": 0, "slider_out_time": 0,
        })
        oid += 1

    inset_n = max(0, int(counts.get("inset", 0)))
    for k in range(1, inset_n + 1):
        ops.append({
            "id": oid,
            "name": f"Metal Spacer {k}# (嵌件压装)",
            "category": "inset", "unit_type": "Inset", "side": "Bottom",
            "process_time": 5, "load_time": 2, "feed_mode": "manual",
            "predecessors": [], "slider_group": "spacer_slider", "conflict_group": None,
            "slider_in_time": 4, "slider_out_time": 4,
        })
        oid += 1

    return ops


def create_project(data: dict[str, Any]) -> dict[str, Any]:
    init_fc_db()
    now = _now_iso()
    template_key = data.get("template_key")
    wizard_counts = data.get("wizard_counts")

    operations = data.get("operations")
    aux = data.get("aux") or FcAuxParams().model_dump()
    line_type = data.get("line_type", "linear")
    target_ct = float(data.get("target_ct", 60.0))
    max_operators = int(data.get("max_operators", 2))
    max_workload_pct = float(data.get("max_workload_pct", 90.0))
    target_add_value_pct = float(data.get("target_add_value_pct", 80.0))
    max_stations = int(data.get("max_stations", 6))

    if template_key and template_key != "blank":
        found = next((p for p in get_presets() if p["key"] == template_key), None)
        if found:
            pl = found["payload"]
            operations = pl["operations"]
            aux = data.get("aux") or pl["aux"]
            line_type = data.get("line_type") or pl["line_type"]
            target_ct = float(data.get("target_ct") or pl["target_ct"])
            max_operators = int(data.get("max_operators") or pl["max_operators"])
    elif wizard_counts:
        operations = build_ops_from_wizard(wizard_counts)
    elif operations is None:
        operations = []

    applied_plan = None
    if operations:
        req = FcSolveRequest(
            project_name=data["name"],
            plant=data.get("plant", "Ranipet"),
            line_type=line_type,
            target_ct=target_ct,
            max_operators=max_operators,
            max_workload_pct=max_workload_pct,
            target_add_value_pct=target_add_value_pct,
            max_stations=max_stations,
            operations=operations,
            aux=aux,
            opt_flags=FcOptimizationFlags(),
        )
        applied_plan = solve_fc_timestudy(req)["primary"]

    with _connect() as conn:
        cur = conn.execute(
            """
            INSERT INTO fc_projects
            (code, name, plant, line_type, target_ct, max_operators, max_workload_pct, target_add_value_pct,
             max_stations, operations_json, aux_json, applied_plan_json, revision, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
            """,
            (
                data.get("code", "").strip(),
                data["name"].strip(),
                data.get("plant", "Ranipet").strip(),
                line_type,
                target_ct,
                max_operators,
                max_workload_pct,
                target_add_value_pct,
                max_stations,
                json.dumps(operations, ensure_ascii=False),
                json.dumps(aux, ensure_ascii=False),
                json.dumps(applied_plan, ensure_ascii=False) if applied_plan else None,
                now,
                now,
            ),
        )
        conn.commit()
        return get_project(int(cur.lastrowid))  # type: ignore[return-value]


def update_project(project_id: int, data: dict[str, Any]) -> dict[str, Any] | None:
    init_fc_db()
    existing = get_project(project_id)
    if not existing:
        return None
    now = _now_iso()
    new_rev = existing["revision"] + 1
    operations = data.get("operations", existing["operations"])
    aux = data.get("aux", existing["aux"])
    applied_plan = data["applied_plan"] if "applied_plan" in data else existing["applied_plan"]

    with _connect() as conn:
        conn.execute(
            """
            UPDATE fc_projects
            SET code=?, name=?, plant=?, line_type=?, target_ct=?, max_operators=?,
                max_workload_pct=?, target_add_value_pct=?, max_stations=?,
                operations_json=?, aux_json=?, applied_plan_json=?, revision=?, updated_at=?
            WHERE id=?
            """,
            (
                data.get("code", existing["code"]).strip(),
                data.get("name", existing["name"]).strip(),
                data.get("plant", existing["plant"]).strip(),
                data.get("line_type", existing["line_type"]),
                float(data.get("target_ct", existing["target_ct"])),
                int(data.get("max_operators", existing["max_operators"])),
                float(data.get("max_workload_pct", existing["max_workload_pct"])),
                float(data.get("target_add_value_pct", existing["target_add_value_pct"])),
                int(data.get("max_stations", existing["max_stations"])),
                json.dumps(operations, ensure_ascii=False),
                json.dumps(aux, ensure_ascii=False),
                json.dumps(applied_plan, ensure_ascii=False) if applied_plan else None,
                new_rev,
                now,
                project_id,
            ),
        )
        conn.commit()
    return get_project(project_id)


def duplicate_project(project_id: int) -> dict[str, Any] | None:
    existing = get_project(project_id)
    if not existing:
        return None
    now = _now_iso()
    with _connect() as conn:
        cur = conn.execute(
            """
            INSERT INTO fc_projects
            (code, name, plant, line_type, target_ct, max_operators, max_workload_pct, target_add_value_pct,
             max_stations, operations_json, aux_json, applied_plan_json, revision, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
            """,
            (
                (existing["code"] + "-COPY") if existing["code"] else "",
                existing["name"] + " (副本)",
                existing["plant"],
                existing["line_type"],
                existing["target_ct"],
                existing["max_operators"],
                existing["max_workload_pct"],
                existing["target_add_value_pct"],
                existing["max_stations"],
                json.dumps(existing["operations"], ensure_ascii=False),
                json.dumps(existing["aux"], ensure_ascii=False),
                json.dumps(existing["applied_plan"], ensure_ascii=False) if existing["applied_plan"] else None,
                now,
                now,
            ),
        )
        conn.commit()
        return get_project(int(cur.lastrowid))


def delete_project(project_id: int) -> bool:
    init_fc_db()
    with _connect() as conn:
        cur = conn.execute("DELETE FROM fc_projects WHERE id = ?", (project_id,))
        conn.commit()
        return cur.rowcount > 0
