from __future__ import annotations

from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .fc_timestudy_export import build_fc_timestudy_workbook
from .fc_timestudy_solver import (
    FcEvaluateRequest,
    FcOptimizationFlags,
    FcSolveRequest,
    evaluate_manual_plan,
    get_presets,
    solve_fc_timestudy,
)
from .fc_timestudy_store import (
    build_ops_from_wizard,
    create_catalog_op,
    create_project,
    delete_catalog_op,
    delete_project,
    duplicate_project,
    get_project,
    list_catalog,
    list_projects,
    update_catalog_op,
    update_project,
)

router = APIRouter(prefix="/fc-timestudy", tags=["fc-timestudy"])


class CatalogOpBody(BaseModel):
    code: str = Field(..., min_length=1, max_length=40)
    group_name: str = Field("焊接加工", max_length=40)
    station: str = Field("Finishing Machine", max_length=60)
    name: str = Field(..., min_length=1, max_length=120)
    cn_name: str = Field(..., min_length=1, max_length=120)
    category: str = Field("npw", max_length=20)
    unit_type: str = Field("Standard", max_length=40)
    time_s: float = Field(..., gt=0, le=300)
    default_load_s: float = Field(0.0, ge=0, le=60)
    default_feed_mode: str = Field("none", max_length=20)
    comments: str = Field("", max_length=200)


class ProjectCreateBody(BaseModel):
    code: str = Field("", max_length=60)
    name: str = Field(..., min_length=1, max_length=120)
    plant: str = Field("Ranipet", max_length=60)
    line_type: str = Field("linear", max_length=20)
    target_ct: float = Field(60.0, gt=10, le=300)
    max_operators: int = Field(2, ge=1, le=10)
    max_workload_pct: float = Field(90.0, ge=50, le=100)
    target_add_value_pct: float = Field(80.0, ge=20, le=100)
    max_stations: int = Field(6, ge=1, le=10)
    template_key: str | None = None
    wizard_counts: dict[str, int] | None = None
    operations: list[dict[str, Any]] | None = None
    aux: dict[str, Any] | None = None


class ProjectUpdateBody(BaseModel):
    code: str | None = None
    name: str | None = None
    plant: str | None = None
    line_type: str | None = None
    target_ct: float | None = Field(default=None, gt=10, le=300)
    max_operators: int | None = Field(default=None, ge=1, le=10)
    max_workload_pct: float | None = Field(default=None, ge=50, le=100)
    target_add_value_pct: float | None = Field(default=None, ge=20, le=100)
    max_stations: int | None = Field(default=None, ge=1, le=10)
    operations: list[dict[str, Any]] | None = None
    aux: dict[str, Any] | None = None
    applied_plan: dict[str, Any] | None = None


class ApplyPlanBody(BaseModel):
    plan: dict[str, Any]


# ==============================================================================
# 模板与标准工时库
# ==============================================================================
@router.get("/templates")
def list_templates():
    return {
        "templates": get_presets(),
        "standard_operations": list_catalog(),
    }


@router.get("/presets")
def list_fc_presets():
    return {
        "presets": get_presets(),
        "standard_operations": list_catalog(),
    }


@router.post("/wizard-operations")
def generate_wizard_operations(counts: dict[str, int]):
    return {"operations": build_ops_from_wizard(counts)}


@router.get("/catalog")
def get_catalog():
    return list_catalog()


@router.post("/catalog", status_code=201)
def add_catalog(body: CatalogOpBody):
    try:
        return create_catalog_op(body.model_dump())
    except Exception as exc:
        raise HTTPException(status_code=409, detail=f"编号已存在或参数非法：{exc}") from exc


@router.put("/catalog/{op_id}")
def edit_catalog(op_id: int, body: CatalogOpBody):
    updated = update_catalog_op(op_id, body.model_dump())
    if not updated:
        raise HTTPException(status_code=404, detail="标准工序不存在")
    return updated


@router.delete("/catalog/{op_id}")
def remove_catalog(op_id: int):
    if not delete_catalog_op(op_id):
        raise HTTPException(status_code=404, detail="标准工序不存在")
    return {"deleted": True}


# ==============================================================================
# 项目管理 CRUD & 优化与应用
# ==============================================================================
@router.get("/projects")
def get_projects():
    return list_projects()


@router.post("/projects", status_code=201)
def add_project(body: ProjectCreateBody):
    return create_project(body.model_dump())


@router.get("/projects/{project_id}")
def get_project_detail(project_id: int):
    proj = get_project(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="项目不存在")
    return proj


@router.put("/projects/{project_id}")
def edit_project(project_id: int, body: ProjectUpdateBody):
    payload = {k: v for k, v in body.model_dump().items() if v is not None}
    updated = update_project(project_id, payload)
    if not updated:
        raise HTTPException(status_code=404, detail="项目不存在")
    return updated


@router.post("/projects/{project_id}/duplicate", status_code=201)
def copy_project(project_id: int):
    dup = duplicate_project(project_id)
    if not dup:
        raise HTTPException(status_code=404, detail="项目不存在")
    return dup


@router.delete("/projects/{project_id}")
def remove_project(project_id: int):
    if not delete_project(project_id):
        raise HTTPException(status_code=404, detail="项目不存在")
    return {"deleted": True}


@router.post("/projects/{project_id}/optimize")
def optimize_project(project_id: int):
    proj = get_project(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="项目不存在")
    if not proj["operations"]:
        raise HTTPException(status_code=400, detail="当前项目尚无工艺特征，请先在「工艺配置」中添加工艺项")
    req = FcSolveRequest(
        project_name=proj["name"],
        plant=proj["plant"],
        line_type=proj["line_type"],
        target_ct=proj["target_ct"],
        max_operators=proj["max_operators"],
        max_workload_pct=proj["max_workload_pct"],
        target_add_value_pct=proj["target_add_value_pct"],
        max_stations=proj["max_stations"],
        operations=proj["operations"],
        aux=proj["aux"],
        opt_flags=FcOptimizationFlags(),
    )
    return solve_fc_timestudy(req)


@router.post("/projects/{project_id}/apply-plan")
def apply_project_plan(project_id: int, body: ApplyPlanBody):
    updated = update_project(project_id, {"applied_plan": body.plan})
    if not updated:
        raise HTTPException(status_code=404, detail="项目不存在")
    return updated


# ==============================================================================
# 无状态求解、微调评估与 Excel 导出
# ==============================================================================
@router.post("/solve")
def solve_fc_plan(payload: FcSolveRequest):
    return solve_fc_timestudy(payload)


@router.post("/evaluate")
def evaluate_fc_plan(payload: FcEvaluateRequest):
    return evaluate_manual_plan(payload)


@router.post("/export")
def export_fc_plan(plan: dict):
    buf = build_fc_timestudy_workbook(plan)
    proj = str(plan.get("project_name", "FC_TimeStudy")).strip() or "FC_TimeStudy"
    filename = f"{proj}_FC_TimeStudy.xlsx"
    encoded = quote(filename)
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{encoded}"},
    )
