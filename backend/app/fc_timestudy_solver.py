from __future__ import annotations

import math
from typing import Any, Literal

from ortools.sat.python import cp_model
from pydantic import BaseModel, Field


# ==============================================================================
# 1. 标准工时定额库（来源于表 1 Op_name& time）
# ==============================================================================
FC_STANDARD_OPERATIONS: list[dict[str, Any]] = [
    {"code": "AUX-01", "group": "辅助动作", "station": "Finishing Machine", "name": "Automatic Unclamping tank shell (down)", "cn_name": "夹具自动松开（下降）", "time_s": 3.0, "comments": "标准取 2~3s"},
    {"code": "AUX-02", "group": "辅助动作", "station": "Finishing Machine", "name": "Automatic clamping tank (up)", "cn_name": "夹具自动夹紧（上升）", "time_s": 3.0, "comments": "标准取 2~3s"},
    {"code": "AUX-03", "group": "人工上料", "station": "Finishing Machine", "name": "load components (2 or more together)", "cn_name": "人工装普通小件（无方向要求）", "time_s": 3.0, "comments": "如 HS Boss 等"},
    {"code": "AUX-04", "group": "人工上料", "station": "Finishing Machine", "name": "load components (with orientation)", "cn_name": "人工装定向件（有方向要求）", "time_s": 4.0, "comments": "如 ICV、Nipple 等阀门"},
    {"code": "AUX-05", "group": "人工上料", "station": "Finishing Machine", "name": "go out of light curtain & gripper back", "cn_name": "退出安全光栅并复位抓手", "time_s": 2.0, "comments": "component 加载完毕"},
    {"code": "AUX-06", "group": "人工上下料", "station": "Finishing Machine", "name": "Loading the tank shell", "cn_name": "人工装载油箱壳体", "time_s": 5.0, "comments": "单人搬运装夹 4~5s"},
    {"code": "AUX-07", "group": "人工上下料", "station": "Finishing Machine", "name": "Push button for start cycle", "cn_name": "按下循环启动按钮", "time_s": 2.0, "comments": "含人体移动时间"},
    {"code": "AUX-08", "group": "扫码防错", "station": "Finishing Machine", "name": "Fixed bar code scanning & interlock", "cn_name": "固定式自动扫码与数据库互锁", "time_s": 2.0, "comments": "固定扫码枪 1~2s"},
    {"code": "AUX-09", "group": "扫码防错", "station": "Finishing Machine", "name": "scan bar code (manual)", "cn_name": "人工手持扫码", "time_s": 3.0, "comments": "manual scanning"},
    {"code": "AUX-10", "group": "滑台动作", "station": "Finishing Machine", "name": "1 big slide unit to working position", "cn_name": "大滑台进工作位", "time_s": 4.0, "comments": "表1取3s，表2取4s"},
    {"code": "AUX-11", "group": "滑台动作", "station": "Finishing Machine", "name": "1 small slide unit to working position", "cn_name": "小滑台进工作位", "time_s": 3.0, "comments": "表1取2s，表2取3s"},
    {"code": "AUX-12", "group": "滑台动作", "station": "Finishing Machine", "name": "1 big slide unit to home position", "cn_name": "大滑台退回原位", "time_s": 4.0, "comments": "可含排废动作"},
    {"code": "AUX-13", "group": "滑台动作", "station": "Finishing Machine", "name": "1 small slide unit to home position", "cn_name": "小滑台退回原位", "time_s": 3.0, "comments": "小滑台复位"},
    {"code": "AUX-14", "group": "辅助动作", "station": "Finishing Machine", "name": "manual slug reception", "cn_name": "人工接取切割废料", "time_s": 4.0, "comments": "仅 by finger 切割需考虑"},
    {"code": "AUX-15", "group": "人工上下料", "station": "Finishing Machine", "name": "tank transfer out manually to buffer table", "cn_name": "人工卸载油箱至缓冲台", "time_s": 5.0, "comments": "人工下料 4~5s"},
    {"code": "AUX-16", "group": "工位传输", "station": "Finishing Machine", "name": "Transfer shell on slider - manually", "cn_name": "机内滑台人工传递壳体", "time_s": 3.0, "comments": "手动传箱"},
    {"code": "AUX-17", "group": "工位传输", "station": "Finishing Machine", "name": "Transfer shell on slider - automatic", "cn_name": "机内滑台自动传输壳体", "time_s": 4.0, "comments": "自动传箱 3~5s"},
    {"code": "CUT-01", "group": "切孔加工", "station": "Finishing Machine", "name": "C_Punch pin (D > 19mm)", "cn_name": "冲针切孔（直径>19mm）", "time_s": 15.0, "comments": "diameter > 19mm"},
    {"code": "CUT-02", "group": "切孔加工", "station": "Finishing Machine", "name": "C_Cylindrical knife (D < 20mm)", "cn_name": "圆筒刀切孔（直径<20mm）", "time_s": 15.0, "comments": "diameter < 20mm"},
    {"code": "CUT-03", "group": "切孔加工", "station": "Finishing Machine", "name": "C_by finger", "cn_name": "指状铣刀切孔（纯切割）", "time_s": 15.0, "comments": "不含初始化复位时间"},
    {"code": "CUT-04", "group": "切孔加工", "station": "Finishing Machine", "name": "C_by finger initialization time", "cn_name": "指状刀排废与初始化", "time_s": 7.0, "comments": "若为末动作需计入"},
    {"code": "CUT-05", "group": "切孔加工", "station": "Finishing Machine", "name": "C_FSU", "cn_name": "油泵大口切割 (FSU)", "time_s": 15.0, "comments": "Mason jar / FSU 专用单元"},
    {"code": "CUT-06", "group": "切孔加工", "station": "Finishing Machine", "name": "C_Notching", "cn_name": "油泵口防错缺口切割 (Notching)", "time_s": 10.0, "comments": "Notching 专机单元"},
    {"code": "CUT-07", "group": "切孔加工", "station": "Finishing Machine", "name": "C_Punching", "cn_name": "常规小孔冲切 (Punching)", "time_s": 10.0, "comments": "Nipple / ICV / Baffle 孔"},
    {"code": "CUT-08", "group": "切孔加工", "station": "Finishing Machine", "name": "C_Surfacing", "cn_name": "表面修整（氟化油箱）", "time_s": 25.0, "comments": "fluoridation 表面处理"},
    {"code": "WLD-01", "group": "焊接加工", "station": "Finishing Machine", "name": "W_SNPW (D <= 26mm)", "cn_name": "无孔小件热板焊 (NPW-SC)", "time_s": 25.0, "comments": "如 HS Boss、Clip 等"},
    {"code": "WLD-02", "group": "焊接加工", "station": "Finishing Machine", "name": "W_BNPW (D > 26mm)", "cn_name": "无孔大件热板焊 (NPW-BC)", "time_s": 35.0, "comments": "如 Cushion 缓冲垫等 25~35s"},
    {"code": "WLD-03", "group": "焊接加工", "station": "Finishing Machine", "name": "W_SPW", "cn_name": "特殊件热板焊 (SPW)", "time_s": 40.0, "comments": "与 CPW 工艺接近"},
    {"code": "WLD-04", "group": "焊接加工", "station": "Finishing Machine", "name": "W_CPW (40~60mm)", "cn_name": "穿孔中件热板焊 (CPW 40~60mm)", "time_s": 45.0, "comments": "直径 40~60mm"},
    {"code": "WLD-05", "group": "焊接加工", "station": "Finishing Machine", "name": "W_CPW (>60mm)", "cn_name": "穿孔大件热板焊 (CPW >60mm)", "time_s": 50.0, "comments": "ICV / ROV / Baffle / Nipple"},
]


# ==============================================================================
# 2. Pydantic 请求与响应数据模型
# ==============================================================================
class FcOperationInput(BaseModel):
    id: int = Field(..., ge=1)
    name: str = Field(..., min_length=1, max_length=120)
    category: Literal["cutting", "cpw", "npw", "inset"] = "cutting"
    unit_type: str = "Standard"
    side: Literal["Top", "Bottom"] = "Top"
    process_time: float = Field(..., gt=0, le=300)
    load_time: float = Field(0.0, ge=0, le=60)
    feed_mode: Literal["none", "manual", "external_nest", "bowl_feeder"] = "none"
    predecessors: list[int] = Field(default_factory=list)
    slider_group: str | None = None
    conflict_group: str | None = None
    slider_in_time: float = Field(0.0, ge=0, le=30)
    slider_out_time: float = Field(0.0, ge=0, le=30)
    fixed_station: int | None = Field(default=None, ge=1, le=12)
    fixed_batch: int | None = Field(default=None, ge=1, le=4)


class FcAuxParams(BaseModel):
    unload_tank_s: float = Field(4.0, ge=0, le=30)
    unload_tank_heavy_s: float = Field(5.0, ge=0, le=30)
    load_tank_s: float = Field(4.0, ge=0, le=30)
    load_tank_heavy_s: float = Field(5.0, ge=0, le=30)
    push_start_s: float = Field(2.0, ge=0, le=15)
    clamp_s: float = Field(3.0, ge=0, le=15)
    unclamp_s: float = Field(3.0, ge=0, le=15)
    scan_s: float = Field(2.0, ge=0, le=15)
    bowl_pick_s: float = Field(10.0, ge=0, le=30)
    walk_between_stations_s: float = Field(3.0, ge=0, le=20)
    wip_load_s: float = Field(6.0, ge=0, le=30)
    wip_unload_s: float = Field(7.0, ge=0, le=30)
    buffer_transfer_s: float = Field(4.0, ge=0, le=20)
    quality_check_s: float = Field(21.0, ge=0, le=120)
    qc_walk_s: float = Field(2.0, ge=0, le=15)


class FcOptimizationFlags(BaseModel):
    allow_mirror_station: bool = True
    parallel_scan_with_clamp: bool = False
    bowl_pre_pick: bool = False
    external_nest_for_small: bool = False
    reduce_qc_with_inline_check: bool = False
    merge_fsu_notching: bool = False
    prefer_group_by_category: bool = True


class FcSolveRequest(BaseModel):
    project_name: str = Field("AI4I", min_length=1, max_length=80)
    plant: str = Field("Ranipet", max_length=60)
    line_type: Literal["linear", "robotic"] = "linear"
    target_ct: float = Field(60.0, gt=10, le=300)
    max_operators: int = Field(2, ge=1, le=10)
    max_workload_pct: float = Field(90.0, ge=50, le=100)
    target_add_value_pct: float = Field(80.0, ge=20, le=100)
    max_stations: int = Field(6, ge=1, le=10)
    operations: list[FcOperationInput] = Field(..., min_length=1)
    aux: FcAuxParams = Field(default_factory=FcAuxParams)
    opt_flags: FcOptimizationFlags = Field(default_factory=FcOptimizationFlags)


class ManualStationOverride(BaseModel):
    station_index: int = Field(..., ge=1)
    name: str | None = None
    mirror_count: int = Field(1, ge=1, le=3)
    operator_id: int = Field(1, ge=1, le=10)
    op_assignments: list[dict[str, int]] = Field(default_factory=list)  # [{"op_id": 1, "batch": 1}]


class FcEvaluateRequest(BaseModel):
    base: FcSolveRequest
    stations: list[ManualStationOverride] = Field(..., min_length=1)


# ==============================================================================
# 3. 内置项目预设（精确还原表 1 & 表 2 的真实工艺清单）
# ==============================================================================
def get_presets() -> list[dict[str, Any]]:
    ai4i_linear_ops = [
        {"id": 1, "name": "FSU Cutting (油泵大口)", "category": "cutting", "unit_type": "FSU (Mason jar)", "side": "Top", "process_time": 15, "load_time": 0, "feed_mode": "none", "predecessors": [], "slider_group": "fsu_slider", "conflict_group": None, "slider_in_time": 4, "slider_out_time": 4},
        {"id": 2, "name": "Notching Cutting (防错缺口)", "category": "cutting", "unit_type": "Notching", "side": "Top", "process_time": 10, "load_time": 0, "feed_mode": "none", "predecessors": [], "slider_group": "notching_slider", "conflict_group": "top_cut_zone", "slider_in_time": 3, "slider_out_time": 3},
        {"id": 3, "name": "Nipple Cutting (管嘴孔)", "category": "cutting", "unit_type": "Punching pin", "side": "Top", "process_time": 10, "load_time": 0, "feed_mode": "none", "predecessors": [], "slider_group": "cut_unit_slider", "conflict_group": "top_cut_zone", "slider_in_time": 4, "slider_out_time": 4},
        {"id": 4, "name": "ICV Cutting (单向阀孔)", "category": "cutting", "unit_type": "By finger", "side": "Top", "process_time": 10, "load_time": 0, "feed_mode": "none", "predecessors": [], "slider_group": "cut_unit_slider", "conflict_group": "top_cut_zone", "slider_in_time": 4, "slider_out_time": 4},
        {"id": 5, "name": "Baffle Cutting 1# (支架孔1)", "category": "cutting", "unit_type": "Cylinder knife", "side": "Top", "process_time": 10, "load_time": 0, "feed_mode": "none", "predecessors": [], "slider_group": "cut_unit_slider", "conflict_group": "top_cut_zone", "slider_in_time": 4, "slider_out_time": 4},
        {"id": 6, "name": "Baffle Cutting 2# (支架孔2)", "category": "cutting", "unit_type": "Cylinder knife", "side": "Top", "process_time": 10, "load_time": 0, "feed_mode": "none", "predecessors": [], "slider_group": "cut_unit_slider", "conflict_group": "top_cut_zone", "slider_in_time": 4, "slider_out_time": 4},
        {"id": 7, "name": "Baffle Welding 1# (防浪板1)", "category": "cpw", "unit_type": "CPW", "side": "Top", "process_time": 50, "load_time": 0, "feed_mode": "bowl_feeder", "predecessors": [5], "slider_group": "baffle_cpw", "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 8, "name": "Baffle Welding 2# (防浪板2)", "category": "cpw", "unit_type": "CPW", "side": "Top", "process_time": 50, "load_time": 0, "feed_mode": "bowl_feeder", "predecessors": [6], "slider_group": "baffle_cpw", "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 9, "name": "Nipple Welding (管嘴焊接)", "category": "cpw", "unit_type": "CPW", "side": "Top", "process_time": 50, "load_time": 4, "feed_mode": "manual", "predecessors": [3], "slider_group": "valve_cpw", "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 10, "name": "ICV Welding (单向阀焊接)", "category": "cpw", "unit_type": "CPW", "side": "Top", "process_time": 50, "load_time": 4, "feed_mode": "manual", "predecessors": [4], "slider_group": "valve_cpw", "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 11, "name": "HS Boss 1# (隔热罩柱1)", "category": "npw", "unit_type": "NPW-SC", "side": "Bottom", "process_time": 25, "load_time": 3, "feed_mode": "manual", "predecessors": [], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 12, "name": "HS Boss 2# (隔热罩柱2)", "category": "npw", "unit_type": "NPW-SC", "side": "Bottom", "process_time": 25, "load_time": 3, "feed_mode": "manual", "predecessors": [], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 13, "name": "HS Boss 3# (隔热罩柱3)", "category": "npw", "unit_type": "NPW-SC", "side": "Bottom", "process_time": 25, "load_time": 3, "feed_mode": "manual", "predecessors": [], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 14, "name": "HS Boss 4# (隔热罩柱4)", "category": "npw", "unit_type": "NPW-SC", "side": "Bottom", "process_time": 25, "load_time": 3, "feed_mode": "manual", "predecessors": [], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 15, "name": "Metal Spacer 1# (嵌件1)", "category": "inset", "unit_type": "Inset", "side": "Bottom", "process_time": 5, "load_time": 2, "feed_mode": "manual", "predecessors": [], "slider_group": "spacer_slider", "conflict_group": None, "slider_in_time": 4, "slider_out_time": 4},
        {"id": 16, "name": "Metal Spacer 2# (嵌件2)", "category": "inset", "unit_type": "Inset", "side": "Bottom", "process_time": 5, "load_time": 2, "feed_mode": "manual", "predecessors": [], "slider_group": "spacer_slider", "conflict_group": None, "slider_in_time": 4, "slider_out_time": 4},
        {"id": 17, "name": "Metal Spacer 3# (嵌件3)", "category": "inset", "unit_type": "Inset", "side": "Bottom", "process_time": 5, "load_time": 2, "feed_mode": "manual", "predecessors": [], "slider_group": "spacer_slider", "conflict_group": None, "slider_in_time": 4, "slider_out_time": 4},
        {"id": 18, "name": "Metal Spacer 4# (嵌件4)", "category": "inset", "unit_type": "Inset", "side": "Bottom", "process_time": 5, "load_time": 2, "feed_mode": "manual", "predecessors": [], "slider_group": "spacer_slider", "conflict_group": None, "slider_in_time": 4, "slider_out_time": 4},
    ]

    ai4i_robotic_ops = [
        {"id": 1, "name": "FSU Cutting", "category": "cutting", "unit_type": "FSU", "side": "Top", "process_time": 15, "load_time": 0, "feed_mode": "none", "predecessors": [], "slider_group": "fsu_slider", "conflict_group": None, "slider_in_time": 3, "slider_out_time": 3},
        {"id": 2, "name": "ICV Cutting", "category": "cutting", "unit_type": "axis cutting", "side": "Top", "process_time": 10, "load_time": 0, "feed_mode": "none", "predecessors": [], "slider_group": "axis_cut_1", "conflict_group": None, "slider_in_time": 3, "slider_out_time": 3},
        {"id": 3, "name": "ROV Cutting", "category": "cutting", "unit_type": "axis cutting", "side": "Top", "process_time": 10, "load_time": 0, "feed_mode": "none", "predecessors": [], "slider_group": "axis_cut_2", "conflict_group": None, "slider_in_time": 3, "slider_out_time": 3},
        {"id": 4, "name": "FLVV Cutting", "category": "cutting", "unit_type": "axis cutting", "side": "Top", "process_time": 10, "load_time": 0, "feed_mode": "none", "predecessors": [], "slider_group": "axis_cut_2", "conflict_group": None, "slider_in_time": 3, "slider_out_time": 3},
        {"id": 5, "name": "ICV Welding", "category": "cpw", "unit_type": "CPW", "side": "Top", "process_time": 50, "load_time": 3, "feed_mode": "manual", "predecessors": [2], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 6, "name": "ROV Welding", "category": "cpw", "unit_type": "CPW", "side": "Top", "process_time": 50, "load_time": 3, "feed_mode": "manual", "predecessors": [3], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 7, "name": "FLVV Welding", "category": "cpw", "unit_type": "CPW", "side": "Top", "process_time": 50, "load_time": 3, "feed_mode": "manual", "predecessors": [4], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 8, "name": "1way Clip 1# Welding", "category": "npw", "unit_type": "NPW_SC", "side": "Top", "process_time": 25, "load_time": 3, "feed_mode": "manual", "predecessors": [], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 9, "name": "1way Clip 2# Welding", "category": "npw", "unit_type": "NPW_SC", "side": "Top", "process_time": 25, "load_time": 3, "feed_mode": "manual", "predecessors": [], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 10, "name": "1way Clip 3# Welding", "category": "npw", "unit_type": "NPW_SC", "side": "Top", "process_time": 25, "load_time": 3, "feed_mode": "manual", "predecessors": [], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 11, "name": "D16 Clip Welding", "category": "npw", "unit_type": "NPW_SC", "side": "Top", "process_time": 25, "load_time": 3, "feed_mode": "manual", "predecessors": [], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 12, "name": "H/S Boss 1# Welding", "category": "npw", "unit_type": "NPW_SC", "side": "Bottom", "process_time": 25, "load_time": 3, "feed_mode": "manual", "predecessors": [], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 13, "name": "H/S Boss 2# Welding", "category": "npw", "unit_type": "NPW_SC", "side": "Bottom", "process_time": 25, "load_time": 3, "feed_mode": "manual", "predecessors": [], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 14, "name": "H/S Boss 3# Welding", "category": "npw", "unit_type": "NPW_SC", "side": "Bottom", "process_time": 25, "load_time": 3, "feed_mode": "manual", "predecessors": [], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 15, "name": "Low Cushion 1# Welding", "category": "npw", "unit_type": "NPW_BC", "side": "Bottom", "process_time": 35, "load_time": 3, "feed_mode": "manual", "predecessors": [], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 16, "name": "Low Cushion 2# Welding", "category": "npw", "unit_type": "NPW_BC", "side": "Bottom", "process_time": 35, "load_time": 3, "feed_mode": "manual", "predecessors": [], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 17, "name": "Low Cushion 3# Welding", "category": "npw", "unit_type": "NPW_BC", "side": "Bottom", "process_time": 35, "load_time": 3, "feed_mode": "manual", "predecessors": [], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 18, "name": "Low Cushion 4# Welding", "category": "npw", "unit_type": "NPW_BC", "side": "Bottom", "process_time": 35, "load_time": 3, "feed_mode": "manual", "predecessors": [], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 19, "name": "High Cushion 1# Welding", "category": "npw", "unit_type": "NPW_BC", "side": "Top", "process_time": 35, "load_time": 3, "feed_mode": "manual", "predecessors": [], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
        {"id": 20, "name": "High Cushion 2# Welding", "category": "npw", "unit_type": "NPW_BC", "side": "Top", "process_time": 35, "load_time": 3, "feed_mode": "manual", "predecessors": [], "slider_group": None, "conflict_group": None, "slider_in_time": 0, "slider_out_time": 0},
    ]

    return [
        {
            "key": "ai4i_linear_60",
            "title": "AI4I 线性 FC 精加工线（60 UPH / 2 人）",
            "subtitle": "参考 AI4I 线性专机表与交互甘特图，18 项工艺特征（切孔 + CPW + NPW + 嵌件）",
            "payload": {
                "project_name": "AI4I Linear FC",
                "plant": "Ranipet",
                "line_type": "linear",
                "target_ct": 60.0,
                "max_operators": 2,
                "max_workload_pct": 90.0,
                "target_add_value_pct": 80.0,
                "max_stations": 5,
                "operations": ai4i_linear_ops,
                "aux": FcAuxParams().model_dump(),
                "opt_flags": FcOptimizationFlags().model_dump(),
            },
        },
        {
            "key": "ai4i_robotic_45",
            "title": "AI4I 机器人 FC 精加工线（45 UPH / 2 人）",
            "subtitle": "参考表 1 Robotic line，20 项工艺特征（ROV/FLVV/ICV + Clips + Cushions）",
            "payload": {
                "project_name": "AI4I Robotic FC",
                "plant": "Ranipet",
                "line_type": "robotic",
                "target_ct": 80.0,
                "max_operators": 2,
                "max_workload_pct": 90.0,
                "target_add_value_pct": 80.0,
                "max_stations": 5,
                "operations": ai4i_robotic_ops,
                "aux": FcAuxParams(quality_check_s=30.0, wip_load_s=5.0, wip_unload_s=5.0).model_dump(),
                "opt_flags": FcOptimizationFlags(allow_mirror_station=False).model_dump(),
            },
        },
    ]


# ==============================================================================
# 4. 核心工位内秒级 DAG 仿真器（完全对标表 2 Start/Stop 与关键路径）
# ==============================================================================
def _round1(v: float) -> float:
    return round(float(v), 1)


def _effective_feed_mode(op: FcOperationInput, flags: FcOptimizationFlags) -> str:
    if op.feed_mode == "manual" and flags.external_nest_for_small and op.category in {"npw", "inset"}:
        return "external_nest"
    return op.feed_mode


def _simulate_single_station(
    *,
    station_index: int,
    station_name: str,
    mirror_count: int,
    mirror_role: Literal["single", "primary", "mirror"],
    operator_id: int,
    ops_with_batch: list[tuple[FcOperationInput, int]],
    aux: FcAuxParams,
    flags: FcOptimizationFlags,
    external_op_tasks: list[dict[str, Any]],
) -> dict[str, Any]:
    """
    依据表 2 的人机交互物理规则，将一个物理工位展开为精确到秒的 DAG 步骤表。
    """
    steps: list[dict[str, Any]] = []
    step_seq = 0

    def add_step(
        *,
        actor: Literal["OP", "Machine"],
        name: str,
        duration: float,
        preds: list[str],
        op_time_1: float = 0.0,
        op_time_2: float = 0.0,
        machine_time: float = 0.0,
        is_value_added: bool = False,
        batch: int | None = None,
        op_id: int | None = None,
        phase: str = "machine",
    ) -> dict[str, Any]:
        nonlocal step_seq
        step_seq += 1
        sid = f"S{station_index}-{step_seq}"
        start = 0.0
        if preds:
            pred_map = {s["step_id"]: s["stop"] for s in steps}
            start = max((pred_map.get(p, 0.0) for p in preds), default=0.0)
        stop = start + duration
        item = {
            "step_id": sid,
            "actor": actor,
            "operator_label": f"OP{operator_id}#" if actor == "OP" else "Machine",
            "operator_id": operator_id if actor == "OP" else None,
            "name": name,
            "op_time_1": _round1(op_time_1),
            "op_time_2": _round1(op_time_2),
            "machine_time": _round1(machine_time),
            "cycle_time": _round1(duration),
            "start": _round1(start),
            "stop": _round1(stop),
            "predecessor_ids": list(preds),
            "is_value_added": is_value_added,
            "is_critical": False,
            "batch": batch,
            "op_id": op_id,
            "phase": phase,
        }
        steps.append(item)
        return item

    has_cpw = any(op.category == "cpw" for op, _ in ops_with_batch)
    unload_s = aux.unload_tank_heavy_s if (has_cpw or mirror_count > 1) else aux.unload_tank_s
    load_s = aux.load_tank_heavy_s if (has_cpw or mirror_count > 1) else aux.load_tank_s

    # 计算本工位人工机内上料 vs 机外 Nest 预装时间
    manual_in_ops: list[FcOperationInput] = []
    nest_ext_ops: list[FcOperationInput] = []
    bowl_ops: list[FcOperationInput] = []
    for op, _ in ops_with_batch:
        mode = _effective_feed_mode(op, flags)
        if mode == "manual" and op.load_time > 0:
            manual_in_ops.append(op)
        elif mode == "external_nest" and op.load_time > 0:
            nest_ext_ops.append(op)
        elif mode == "bowl_feeder":
            bowl_ops.append(op)

    manual_load_s = sum(op.load_time for op in manual_in_ops)
    nest_load_s = sum(op.load_time for op in nest_ext_ops)

    # 1) 镜像大件焊接站以 Unclamping 起步（对标表 2 ST#3/ST#4）；普通站从人工卸旧箱起步（末尾 Unclamping）
    start_unclamp = mirror_count > 1 or has_cpw
    last_op_step_id: str | None = None
    if start_unclamp and aux.unclamp_s > 0:
        u0 = add_step(
            actor="Machine",
            name="JIG Unclamping (夹具松开)",
            duration=aux.unclamp_s,
            preds=[],
            machine_time=aux.unclamp_s,
            phase="machine_aux",
        )
        last_op_step_id = u0["step_id"]

    # 2) 机内人工换箱链（机停人动，直接计入 Station CT）
    s_unload = add_step(
        actor="OP",
        name="Tank Manual Unloading from JIG (人工卸箱)",
        duration=unload_s,
        preds=[last_op_step_id] if last_op_step_id else [],
        op_time_1=unload_s,
        phase="op_in",
    )
    last_op_step_id = s_unload["step_id"]

    if manual_load_s > 0:
        comp_names = ", ".join(op.name.split("(")[0].strip() for op in manual_in_ops[:4])
        if len(manual_in_ops) > 4:
            comp_names += f" 等{len(manual_in_ops)}件"
        s_comp = add_step(
            actor="OP",
            name=f"Loading Components ({comp_names})",
            duration=manual_load_s,
            preds=[last_op_step_id],
            op_time_1=manual_load_s,
            phase="op_in",
        )
        last_op_step_id = s_comp["step_id"]

    s_load = add_step(
        actor="OP",
        name="Tank Manual Loading on JIG (人工装箱)",
        duration=load_s,
        preds=[last_op_step_id],
        op_time_1=load_s,
        phase="op_in",
    )
    s_start_btn = add_step(
        actor="OP",
        name="Go out of LC & Push Start Cycle (出光栅按启动)",
        duration=aux.push_start_s,
        preds=[s_load["step_id"]],
        op_time_1=aux.push_start_s,
        phase="op_in",
    )
    trigger_id = s_start_btn["step_id"]

    # 3) 机外人工并行链（从按启动钮 trigger_id 开始，与机器自动加工并行！）
    ext_pred = trigger_id
    if nest_load_s > 0:
        nest_names = ", ".join(op.name.split("(")[0].strip() for op in nest_ext_ops[:3])
        if len(nest_ext_ops) > 3:
            nest_names += f" 等{len(nest_ext_ops)}件"
        s_nest = add_step(
            actor="OP",
            name=f"External Nest Pre-loading ({nest_names}) [机外并行]",
            duration=nest_load_s,
            preds=[ext_pred],
            op_time_1=nest_load_s,
            phase="op_out",
        )
        ext_pred = s_nest["step_id"]

    for ext in external_op_tasks:
        dur = float(ext["duration"])
        if dur <= 0:
            continue
        is_ie = ext.get("kind", "op2") == "op2"
        s_ext = add_step(
            actor="OP",
            name=ext["name"],
            duration=dur,
            preds=[ext_pred],
            op_time_1=0.0 if is_ie else dur,
            op_time_2=dur if is_ie else 0.0,
            phase="op_out",
        )
        ext_pred = s_ext["step_id"]

    # 4) 机内自动加工链（从 trigger_id 开始）
    s_clamp = add_step(
        actor="Machine",
        name="JIG Clamping (夹具自动夹紧)",
        duration=aux.clamp_s,
        preds=[trigger_id],
        machine_time=aux.clamp_s,
        phase="machine_aux",
    )
    if aux.scan_s > 0:
        scan_preds = [trigger_id] if flags.parallel_scan_with_clamp else [s_clamp["step_id"]]
        s_scan = add_step(
            actor="Machine",
            name="Barcode Auto Scanning (自动扫码)" + (" [与夹紧并行]" if flags.parallel_scan_with_clamp else ""),
            duration=aux.scan_s,
            preds=scan_preds,
            machine_time=aux.scan_s,
            phase="machine_aux",
        )
        ready_preds = [s_clamp["step_id"], s_scan["step_id"]]
    else:
        ready_preds = [s_clamp["step_id"]]

    # 振动盘供料准备（如 Baffle）：默认从按启动钮起取料（与夹紧扫码并行），开启预取料则提前在人工换箱阶段完成
    bowl_ready_map: dict[int, str] = {}
    if bowl_ops and aux.bowl_pick_s > 0:
        for bop in bowl_ops:
            if flags.bowl_pre_pick:
                # 预取料在机外于人工换箱窗口完成，夹紧扫码后零等待
                s_bp = add_step(
                    actor="Machine",
                    name=f"{bop.name.split('(')[0].strip()} Pre-pick from Bowl Feeder [换箱预取]",
                    duration=min(aux.bowl_pick_s, s_start_btn["stop"]),
                    preds=[],
                    machine_time=min(aux.bowl_pick_s, s_start_btn["stop"]),
                    phase="machine_aux",
                )
                bowl_ready_map[bop.id] = s_bp["step_id"]
            else:
                s_bp = add_step(
                    actor="Machine",
                    name=f"{bop.name.split('(')[0].strip()} Pick from Bowl Feeder (振动盘取料)",
                    duration=aux.bowl_pick_s,
                    preds=[trigger_id],
                    machine_time=aux.bowl_pick_s,
                    phase="machine_aux",
                )
                bowl_ready_map[bop.id] = s_bp["step_id"]

    # 按批次（batch = 1, 2, ...）与滑台分组（slider_group）展开加工步骤
    batches = sorted({b for _, b in ops_with_batch})
    batch_end_steps: dict[int, list[str]] = {}
    all_branch_ends: list[str] = []

    for b_idx in batches:
        b_ops = [op for op, b in ops_with_batch if b == b_idx]
        # 确定本批次开始前置：batch 1 等夹紧扫码完；batch > 1 等上一批次结束（或受空间互斥约束）
        base_preds = list(ready_preds) if b_idx == batches[0] else list(batch_end_steps.get(batches[batches.index(b_idx) - 1], ready_preds))

        # 按 slider_group 归类，同一滑台共用一次进/退动作
        grouped: dict[str, list[FcOperationInput]] = {}
        ungrouped: list[FcOperationInput] = []
        for op in b_ops:
            if op.slider_group and (op.slider_in_time > 0 or op.slider_out_time > 0):
                grouped.setdefault(op.slider_group, []).append(op)
            else:
                ungrouped.append(op)

        current_batch_ends: list[str] = []

        # 有滑台的工艺组
        for sg_name, sg_ops in grouped.items():
            in_t = max(o.slider_in_time for o in sg_ops)
            out_t = max(o.slider_out_time for o in sg_ops)
            op_preds = list(base_preds)
            if in_t > 0:
                s_in = add_step(
                    actor="Machine",
                    name=f"{sg_name} Slider to WP (滑台进工作位)",
                    duration=in_t,
                    preds=base_preds,
                    machine_time=in_t,
                    batch=b_idx,
                    phase="machine_aux",
                )
                op_preds = [s_in["step_id"]]

            proc_end_ids: list[str] = []
            for op in sg_ops:
                p_preds = list(op_preds)
                if op.id in bowl_ready_map:
                    p_preds.append(bowl_ready_map[op.id])
                s_proc = add_step(
                    actor="Machine",
                    name=op.name,
                    duration=op.process_time,
                    preds=p_preds,
                    machine_time=op.process_time,
                    is_value_added=True,
                    batch=b_idx,
                    op_id=op.id,
                    phase="value_added",
                )
                proc_end_ids.append(s_proc["step_id"])

            if out_t > 0:
                s_out = add_step(
                    actor="Machine",
                    name=f"{sg_name} Slider to HP (滑台退回/排废)",
                    duration=out_t,
                    preds=proc_end_ids,
                    machine_time=out_t,
                    batch=b_idx,
                    phase="machine_aux",
                )
                current_batch_ends.append(s_out["step_id"])
            else:
                current_batch_ends.extend(proc_end_ids)

        # 无滑台工艺（如直压焊头 NPW/CPW）
        for op in ungrouped:
            p_preds = list(base_preds)
            if op.id in bowl_ready_map:
                p_preds.append(bowl_ready_map[op.id])
            s_proc = add_step(
                actor="Machine",
                name=op.name,
                duration=op.process_time,
                preds=p_preds,
                machine_time=op.process_time,
                is_value_added=True,
                batch=b_idx,
                op_id=op.id,
                phase="value_added",
            )
            current_batch_ends.append(s_proc["step_id"])

        batch_end_steps[b_idx] = current_batch_ends
        all_branch_ends.extend(current_batch_ends)

    # 5) 普通站末尾夹具松开（必须汇合所有机内加工支路 MAX(Stop)）
    machine_end_preds = all_branch_ends if all_branch_ends else ready_preds
    if not start_unclamp and aux.unclamp_s > 0:
        s_unclamp = add_step(
            actor="Machine",
            name="JIG Unclamping (夹具松开)",
            duration=aux.unclamp_s,
            preds=machine_end_preds,
            machine_time=aux.unclamp_s,
            phase="machine_aux",
        )
        final_machine_ids = [s_unclamp["step_id"]]
    else:
        final_machine_ids = machine_end_preds

    # 6) 计算工位节拍（只看设备与机内动作链的结束时间，以及若机外动作超时才取最大）
    step_by_id = {s["step_id"]: s for s in steps}
    machine_cycle_end = max((step_by_id[sid]["stop"] for sid in final_machine_ids), default=0.0)
    all_stop_max = max((s["stop"] for s in steps), default=0.0)
    # 物理工位节拍以设备完整循环为主（机外作业若未超出设备循环，不拉长工位节拍）
    station_ct = machine_cycle_end

    # 反向追踪关键路径（从决定 machine_cycle_end 的终点回溯）
    crit_ids: set[str] = set()

    def mark_crit(sid: str) -> None:
        if sid in crit_ids:
            return
        crit_ids.add(sid)
        st = step_by_id[sid]
        for pid in st["predecessor_ids"]:
            p = step_by_id.get(pid)
            if p and abs(p["stop"] - st["start"]) < 1e-6:
                mark_crit(pid)

    for sid in final_machine_ids:
        if abs(step_by_id[sid]["stop"] - machine_cycle_end) < 1e-6:
            mark_crit(sid)
    for s in steps:
        s["is_critical"] = s["step_id"] in crit_ids

    # 汇总表 1 风格的批次数据与 KPI
    batch_max: dict[int, float] = {}
    for b in (1, 2, 3, 4):
        vals = [op.process_time for op, ob in ops_with_batch if ob == b]
        batch_max[b] = max(vals) if vals else 0.0
    sub_total_process = sum(batch_max.values())

    # 增值加工时间（定义同表 2：本工位各批次最长核心切孔/焊接之和）
    value_added_time = sub_total_process
    machine_add_value_pct = (value_added_time / station_ct * 100.0) if station_ct > 0 else 0.0

    op_in_time = sum(s["cycle_time"] for s in steps if s["actor"] == "OP" and s["phase"] == "op_in")
    op_out_time = sum(s["cycle_time"] for s in steps if s["actor"] == "OP" and s["phase"] == "op_out")
    op_total_time = op_in_time + op_out_time
    machine_auto_window = max(0.0, station_ct - s_start_btn["stop"])

    effective_ct = station_ct / mirror_count
    uph = 3600.0 / effective_ct if effective_ct > 0 else 0.0

    return {
        "station_index": station_index,
        "name": station_name,
        "mirror_count": mirror_count,
        "mirror_role": mirror_role,
        "operator_id": operator_id,
        "operator_label": f"OP{operator_id}#",
        "operations": [
            {
                "op_id": op.id,
                "name": op.name,
                "category": op.category,
                "unit_type": op.unit_type,
                "side": op.side,
                "process_time": op.process_time,
                "feed_mode": _effective_feed_mode(op, flags),
                "batch": b,
            }
            for op, b in sorted(ops_with_batch, key=lambda x: (x[1], x[0].id))
        ],
        "batch_max": {f"T#{b}": _round1(batch_max[b]) for b in (1, 2, 3, 4)},
        "sub_total_process_s": _round1(sub_total_process),
        "op_in_station_s": _round1(op_in_time),
        "op_out_station_s": _round1(op_out_time),
        "operator_total_s": _round1(op_total_time),
        "machine_auto_window_s": _round1(machine_auto_window),
        "station_ct_s": _round1(station_ct),
        "effective_ct_s": _round1(effective_ct),
        "station_uph": _round1(uph),
        "all_timeline_end_s": _round1(all_stop_max),
        "value_added_s": _round1(value_added_time),
        "machine_add_value_pct": _round1(machine_add_value_pct),
        "steps": steps,
    }


# ==============================================================================
# 5. OR-Tools CP-SAT 智能工位分配与人员分区求解器
# ==============================================================================
def _preprocess_operations(
    operations: list[FcOperationInput], flags: FcOptimizationFlags
) -> list[FcOperationInput]:
    """根据优化开关预处理工序（如 FSU + Notching 复合刀头合并）。"""
    ops = [op.model_copy(deep=True) for op in operations]
    if flags.merge_fsu_notching:
        fsu = next((o for o in ops if "fsu" in o.name.lower() and o.category == "cutting"), None)
        notch = next((o for o in ops if "notch" in o.name.lower() and o.category == "cutting"), None)
        if fsu and notch:
            fsu.name = f"{fsu.name} + Notching 复合"
            # 把依赖 Notching 的工序改接到 FSU
            for o in ops:
                o.predecessors = [fsu.id if p == notch.id else p for p in o.predecessors]
            ops = [o for o in ops if o.id != notch.id]
    return ops


def _solve_logical_stations(req: FcSolveRequest, ops: list[FcOperationInput]) -> list[dict[str, Any]]:
    """
    使用 OR-Tools CP-SAT 将全部工艺点自动分配到最少且最均衡的逻辑工位，
    同时自动决策是否需要 Copy/Mirror 并联以及站内 X1/X2 批次。
    """
    n_ops = len(ops)
    op_idx = {op.id: i for i, op in enumerate(ops)}
    aux = req.aux
    flags = req.opt_flags
    max_s = min(req.max_stations, max(2, n_ops))
    scale = 10  # 0.1 秒整数缩放

    model = cp_model.CpModel()

    # 变量：assign[i, s, b] 表示工序 i 分配到逻辑工位 s (0..max_s-1) 的批次 b (0=X1, 1=X2)
    assign: dict[tuple[int, int, int], cp_model.IntVar] = {}
    in_station: dict[tuple[int, int], cp_model.IntVar] = {}
    for i in range(n_ops):
        for s in range(max_s):
            in_station[(i, s)] = model.NewBoolVar(f"in_{i}_{s}")
            b_vars = []
            for b in (0, 1):
                v = model.NewBoolVar(f"a_{i}_{s}_{b}")
                assign[(i, s, b)] = v
                b_vars.append(v)
            model.Add(sum(b_vars) == in_station[(i, s)])
        model.Add(sum(in_station[(i, s)] for s in range(max_s)) == 1)

    # 工位启用与镜像倍增变量
    used = [model.NewBoolVar(f"used_{s}") for s in range(max_s)]
    is_mirror = [model.NewBoolVar(f"mirror_{s}") for s in range(max_s)]

    for s in range(max_s):
        for i in range(n_ops):
            model.Add(in_station[(i, s)] <= used[s])
        model.Add(sum(in_station[(i, s)] for i in range(n_ops)) >= used[s])
        if not flags.allow_mirror_station:
            model.Add(is_mirror[s] == 0)
        else:
            model.Add(is_mirror[s] <= used[s])
        # 对称破除：启用工位必须连续靠前
        if s > 0:
            model.Add(used[s] <= used[s - 1])

    # 锁定工位/批次约束
    st_of = []
    batch_of = []
    for i, op in enumerate(ops):
        sv = model.NewIntVar(0, max_s - 1, f"st_{i}")
        bv = model.NewIntVar(0, 1, f"bt_{i}")
        model.Add(sv == sum(s * in_station[(i, s)] for s in range(max_s)))
        model.Add(bv == sum(b * assign[(i, s, b)] for s in range(max_s) for b in (0, 1)))
        if op.fixed_station is not None and 1 <= op.fixed_station <= max_s:
            model.Add(sv == op.fixed_station - 1)
        if op.fixed_batch is not None and op.fixed_batch in (1, 2):
            model.Add(bv == op.fixed_batch - 1)
        st_of.append(sv)
        batch_of.append(bv)

    # 前置硬约束（先切后焊：前置工位 <= 后置工位；同工位时 前置批次 < 后置批次）
    for i, op in enumerate(ops):
        for pred_id in op.predecessors:
            if pred_id not in op_idx:
                continue
            p = op_idx[pred_id]
            model.Add(st_of[p] <= st_of[i])
            same_st = model.NewBoolVar(f"same_pred_{p}_{i}")
            model.Add(st_of[p] == st_of[i]).OnlyEnforceIf(same_st)
            model.Add(st_of[p] != st_of[i]).OnlyEnforceIf(same_st.Not())
            model.Add(batch_of[p] + 1 <= batch_of[i]).OnlyEnforceIf(same_st)

    # 空间冲突约束：同 conflict_group 但不同 slider_group 的工序，若在同一工位内必须分到不同批次
    for i in range(n_ops):
        for j in range(i + 1, n_ops):
            oi, oj = ops[i], ops[j]
            if oi.conflict_group and oi.conflict_group == oj.conflict_group and oi.slider_group != oj.slider_group:
                same_s = model.NewBoolVar(f"conf_s_{i}_{j}")
                model.Add(st_of[i] == st_of[j]).OnlyEnforceIf(same_s)
                model.Add(st_of[i] != st_of[j]).OnlyEnforceIf(same_s.Not())
                model.Add(batch_of[i] != batch_of[j]).OnlyEnforceIf(same_s)

    # 同一共用滑台组（如 4 个 Metal Spacer）强制分配到同一工位同一批次，避免重复造滑台
    slider_groups: dict[str, list[int]] = {}
    for i, op in enumerate(ops):
        if op.slider_group:
            slider_groups.setdefault(op.slider_group, []).append(i)
    for sg, idxs in slider_groups.items():
        if len(idxs) > 1:
            first = idxs[0]
            for other in idxs[1:]:
                model.Add(st_of[other] == st_of[first])
                model.Add(batch_of[other] == batch_of[first])

    # 每工位精确时间上界估算、镜像投资约束、以及操作工负荷约束
    base_fixed_aux = aux.unload_tank_s + aux.load_tank_s + aux.push_start_s + aux.clamp_s + aux.unclamp_s + (0.0 if flags.parallel_scan_with_clamp else aux.scan_s)
    base_fixed_int = int(round(base_fixed_aux * scale))
    target_ct_int = int(round(req.target_ct * scale))
    qc_eff = aux.quality_check_s * 0.55 if flags.reduce_qc_with_inline_check else aux.quality_check_s
    # 镜像站由1名操作工看管双站时，单站允许承接的人工上料时间上限（防止把非瓶颈件塞进镜像站导致OP2爆负荷）
    mirror_cycle_limit_int = int(round(2.0 * req.target_ct * (req.max_workload_pct / 100.0) * scale))
    mirror_fixed_op_int = int(round((2.0 * (aux.unload_tank_heavy_s + aux.load_tank_heavy_s + aux.push_start_s + qc_eff + aux.wip_unload_s) + aux.buffer_transfer_s + aux.qc_walk_s + aux.walk_between_stations_s) * scale))

    # 软目标辅助：允许少量超时松弛（防止极严苛输入直接 INFEASIBLE，方便输出不可行诊断！）
    overtime_vars = []
    op_over_vars = []
    mirror_extra_ops_penalties = []
    station_ct_vars = []
    category_mix_penalties = []
    max_ops_per_station = 8 if req.line_type == "linear" else 10

    for s in range(max_s):
        # 物理治具空间上限：单站避免塞入过多加工头导致机械干涉
        if n_ops > max_ops_per_station:
            model.Add(sum(in_station[(i, s)] for i in range(n_ops)) <= max_ops_per_station)

        has_cpw_s = model.NewBoolVar(f"has_cpw_{s}")
        has_cut_s = model.NewBoolVar(f"has_cut_{s}")
        has_bowl_s = model.NewBoolVar(f"has_bowl_{s}")

        cpw_idxs = [i for i, o in enumerate(ops) if o.category == "cpw"]
        cut_idxs = [i for i, o in enumerate(ops) if o.category == "cutting"]
        bowl_idxs = [i for i, o in enumerate(ops) if _effective_feed_mode(o, flags) == "bowl_feeder"]

        if cpw_idxs:
            model.AddMaxEquality(has_cpw_s, [in_station[(i, s)] for i in cpw_idxs])
        else:
            model.Add(has_cpw_s == 0)
        if cut_idxs:
            model.AddMaxEquality(has_cut_s, [in_station[(i, s)] for i in cut_idxs])
        else:
            model.Add(has_cut_s == 0)
        if bowl_idxs:
            model.AddMaxEquality(has_bowl_s, [in_station[(i, s)] for i in bowl_idxs])
        else:
            model.Add(has_bowl_s == 0)

        # 线性线倾向将“切孔”与“大件 CPW 焊接”分开（避免切孔废料污染热板焊接）
        if req.line_type == "linear" and flags.prefer_group_by_category:
            mix = model.NewBoolVar(f"mix_cut_cpw_{s}")
            model.Add(mix >= has_cut_s + has_cpw_s - 1)
            category_mix_penalties.append(mix)

        # 工业工程投资原则：非 CPW/非超拍工序尽量不要放进镜像站（否则要买双份模具/焊头！）
        for i, op in enumerate(ops):
            if op.category != "cpw" and op.process_time < req.target_ct * 0.65:
                in_mir = model.NewBoolVar(f"non_bn_in_mir_{i}_{s}")
                model.Add(in_mir >= in_station[(i, s)] + is_mirror[s] - 1)
                mirror_extra_ops_penalties.append(in_mir)

        # 各批次最大机内加工+滑台时间
        batch_max_vars = []
        for b in (0, 1):
            b_max = model.NewIntVar(0, 3000, f"bmax_{s}_{b}")
            for i, op in enumerate(ops):
                op_dur = op.process_time + op.slider_in_time + op.slider_out_time
                # 若是振动盘且未预取，夹紧扫码同步期间取料可能多出额外等待
                if _effective_feed_mode(op, flags) == "bowl_feeder" and not flags.bowl_pre_pick:
                    extra_wait = max(0.0, aux.bowl_pick_s - aux.clamp_s - (0.0 if flags.parallel_scan_with_clamp else aux.scan_s))
                    op_dur += extra_wait
                model.Add(b_max >= int(round(op_dur * scale)) * assign[(i, s, b)])
            batch_max_vars.append(b_max)

        # 机内人工上料时间之和 vs 全部人工上料时间（含机外 Nest）
        manual_load_sum = sum(
            int(round(op.load_time * scale)) * in_station[(i, s)]
            for i, op in enumerate(ops)
            if _effective_feed_mode(op, flags) == "manual" and op.load_time > 0
        )
        all_op_load_sum = sum(
            int(round(op.load_time * scale)) * in_station[(i, s)]
            for i, op in enumerate(ops)
            if _effective_feed_mode(op, flags) in {"manual", "external_nest"} and op.load_time > 0
        )

        # 镜像站操作工负荷保护约束：2 * all_op_load_sum + mirror_fixed_op <= mirror_cycle_limit + op_over
        op_over = model.NewIntVar(0, 5000, f"op_over_{s}")
        model.Add(
            2 * all_op_load_sum + mirror_fixed_op_int - 5000 * (1 - is_mirror[s])
            <= mirror_cycle_limit_int + op_over
        )
        op_over_vars.append(op_over)

        heavy_delta = int(round(((aux.unload_tank_heavy_s - aux.unload_tank_s) + (aux.load_tank_heavy_s - aux.load_tank_s)) * scale))
        est_ct = model.NewIntVar(0, 5000, f"est_ct_{s}")
        model.Add(
            est_ct
            == base_fixed_int * used[s]
            + heavy_delta * has_cpw_s
            + manual_load_sum
            + batch_max_vars[0]
            + batch_max_vars[1]
        )
        station_ct_vars.append(est_ct)

        # 节拍上限约束：est_ct <= target_ct * (1 + is_mirror[s]) + overtime[s]
        over = model.NewIntVar(0, 5000, f"over_{s}")
        model.Add(est_ct <= target_ct_int * (1 + is_mirror[s]) + over)
        overtime_vars.append(over)

    # 物理工位总数（普通站=1，镜像站=2）
    total_physical_stations = sum(used[s] + is_mirror[s] for s in range(max_s))
    # 最大单站等效负荷（促使前道节拍均衡）
    max_single_ct = model.NewIntVar(0, 5000, "max_single_ct")
    for s in range(max_s):
        model.Add(max_single_ct >= station_ct_vars[s] - 5000 * is_mirror[s])

    # 目标函数：1. 零超时 & 零超负荷(最高权重)  2. 避免非瓶颈小件进镜像站(省双份模具)  3. 物理工位数最少  4. 切焊分离清爽  5. 镜像站靠后排便于末端分流入库
    total_batch2 = sum(batch_of)
    mirror_early_penalty = sum((max_s - 1 - s) * is_mirror[s] for s in range(max_s))
    model.Minimize(
        100000 * sum(overtime_vars)
        + 60000 * sum(op_over_vars)
        + 2500 * sum(mirror_extra_ops_penalties)
        + 1200 * total_physical_stations
        + 600 * sum(category_mix_penalties)
        + 80 * mirror_early_penalty
        + 40 * total_batch2
        + 2 * max_single_ct
    )

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 3.0
    solver.parameters.num_search_workers = 4
    status = solver.Solve(model)

    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        # 极端兜底：按类别分成前切后焊
        return _fallback_logical_stations(ops, req)

    logical_stations: list[dict[str, Any]] = []
    for s in range(max_s):
        if solver.Value(used[s]) == 0:
            continue
        s_ops: list[tuple[FcOperationInput, int]] = []
        for i, op in enumerate(ops):
            if solver.Value(in_station[(i, s)]) == 1:
                b = solver.Value(batch_of[i]) + 1
                s_ops.append((op, b))
        # 规范化批次号（若只有 batch 2 则降为 batch 1）
        if s_ops and all(b == 2 for _, b in s_ops):
            s_ops = [(op, 1) for op, _ in s_ops]
        mirror_n = 2 if solver.Value(is_mirror[s]) == 1 else 1
        logical_stations.append(
            {
                "mirror_count": mirror_n,
                "ops_with_batch": s_ops,
            }
        )
    return logical_stations


def _fallback_logical_stations(ops: list[FcOperationInput], req: FcSolveRequest) -> list[dict[str, Any]]:
    cut_ops = [(op, 1) for op in ops if op.category in {"cutting", "inset"}]
    wld_ops = [(op, 1) for op in ops if op.category not in {"cutting", "inset"}]
    res = []
    if cut_ops:
        res.append({"mirror_count": 1, "ops_with_batch": cut_ops})
    if wld_ops:
        res.append({"mirror_count": 2 if req.opt_flags.allow_mirror_station else 1, "ops_with_batch": wld_ops})
    return res


def _build_full_plan_from_physical_layout(
    req: FcSolveRequest,
    ops: list[FcOperationInput],
    physical_defs: list[dict[str, Any]],
    operator_assignments: list[int] | None = None,
) -> dict[str, Any]:
    """
    给定物理工位列表（含镜像展开），自动完成：
    1. 操作工连续区间分配（若未指定）
    2. 机外人工任务（WIP来料、质检、WIP下料、行走）塞窗分配
    3. 逐站秒级 DAG 仿真 + 关键路径标记
    4. 整线 KPI、操作工巡回全景、跨站干涉检查与优化诊断
    """
    aux = req.aux
    flags = req.opt_flags
    n_phys = len(physical_defs)
    qc_time = _round1(aux.quality_check_s * 0.55) if flags.reduce_qc_with_inline_check else aux.quality_check_s

    # 先对每个物理站做一次空外业预估，获取基础机内人工时间与自动窗口
    prelim_in_op: list[float] = []
    prelim_auto_win: list[float] = []
    for idx, pdef in enumerate(physical_defs):
        pre = _simulate_single_station(
            station_index=idx + 1,
            station_name=pdef["name"],
            mirror_count=pdef["mirror_count"],
            mirror_role=pdef["mirror_role"],
            operator_id=1,
            ops_with_batch=pdef["ops_with_batch"],
            aux=aux,
            flags=flags,
            external_op_tasks=[],
        )
        prelim_in_op.append(pre["operator_total_s"])
        prelim_auto_win.append(pre["machine_auto_window_s"])

    # 将物理站分组为“逻辑块”（一对镜像站作为一个整体块，优先由同一名操作工看管）
    blocks: list[list[int]] = []
    i = 0
    while i < n_phys:
        if physical_defs[i]["mirror_role"] == "primary" and i + 1 < n_phys and physical_defs[i + 1]["mirror_role"] == "mirror":
            blocks.append([i, i + 1])
            i += 2
        else:
            blocks.append([i])
            i += 1

    # 操作工分配：若未手动指定，则在 1..min(max_operators, len(blocks)) 中找满足负荷红线的最少人数；若超红线则用 max_operators 做最均衡切分
    if operator_assignments is None:
        operator_assignments = _optimize_operator_partition(
            blocks=blocks,
            physical_defs=physical_defs,
            prelim_in_op=prelim_in_op,
            aux=aux,
            qc_time=qc_time,
            target_ct=req.target_ct,
            max_operators=req.max_operators,
            max_workload_pct=req.max_workload_pct,
        )

    # 按操作工整理其看管的物理工位，分配机外任务（行走、WIP、质检）
    op_to_stations: dict[int, list[int]] = {}
    for s_idx, op_id in enumerate(operator_assignments):
        op_to_stations.setdefault(op_id, []).append(s_idx)

    # 决定哪一个操作工承担终检与放 WIP（优先放在最后一个工位所属操作工，特别是镜像站大空窗中）
    last_station_idx = n_phys - 1
    ext_tasks_by_station: dict[int, list[dict[str, Any]]] = {idx: [] for idx in range(n_phys)}

    # 1) 首站（idx=0）增加从输送线取新箱放到缓冲台
    if aux.wip_load_s > 0:
        ext_tasks_by_station[0].append({
            "name": "Move to Conveyor & Take Tank to Buffer (来料取箱至缓冲台)",
            "duration": aux.wip_load_s,
            "kind": "op2",
        })

    # 2) 末站质检与放 WIP（如果最后两站是同一操作工管的镜像双站，完全复刻表 2 OP2# 逻辑：primary 推缓冲台，mirror 连做两箱质检与放 WIP）
    if (
        n_phys >= 2
        and physical_defs[last_station_idx]["mirror_role"] == "mirror"
        and physical_defs[last_station_idx - 1]["mirror_role"] == "primary"
        and operator_assignments[last_station_idx] == operator_assignments[last_station_idx - 1]
    ):
        prim_idx = last_station_idx - 1
        mirr_idx = last_station_idx
        if aux.buffer_transfer_s > 0:
            ext_tasks_by_station[prim_idx].append({
                "name": "Push Tank to QC Buffer Table (成品推至质检缓冲台)",
                "duration": aux.buffer_transfer_s,
                "kind": "op1",
            })
        if qc_time > 0:
            ext_tasks_by_station[mirr_idx].append({
                "name": f"Quality Check for {physical_defs[mirr_idx]['name']} (成品全检)",
                "duration": qc_time,
                "kind": "op2",
            })
        if aux.wip_unload_s > 0:
            ext_tasks_by_station[mirr_idx].append({
                "name": "Put Tank on WIP / FG Rack (成品入库)",
                "duration": aux.wip_unload_s,
                "kind": "op2",
            })
        if aux.qc_walk_s > 0:
            ext_tasks_by_station[mirr_idx].append({
                "name": f"Walk to {physical_defs[prim_idx]['name']} QC Table (走向另一站质检台)",
                "duration": aux.qc_walk_s,
                "kind": "op1",
            })
        if qc_time > 0:
            ext_tasks_by_station[mirr_idx].append({
                "name": f"Quality Check for {physical_defs[prim_idx]['name']} (另一站成品全检)",
                "duration": qc_time,
                "kind": "op2",
            })
        if aux.wip_unload_s > 0:
            ext_tasks_by_station[mirr_idx].append({
                "name": "Put Tank on WIP / FG Rack (另一站成品入库)",
                "duration": aux.wip_unload_s,
                "kind": "op2",
            })
    else:
        # 末站为普通单站，或镜像站由不同人看管：每台末站各自做质检 + 放 WIP
        terminal_idxs = [last_station_idx]
        if physical_defs[last_station_idx]["mirror_role"] == "mirror" and last_station_idx - 1 >= 0:
            terminal_idxs = [last_station_idx - 1, last_station_idx]
        for tidx in terminal_idxs:
            if qc_time > 0:
                ext_tasks_by_station[tidx].append({
                    "name": f"Quality Check ({physical_defs[tidx]['name']} 成品全检)",
                    "duration": qc_time,
                    "kind": "op2",
                })
            if aux.wip_unload_s > 0:
                ext_tasks_by_station[tidx].append({
                    "name": "Put Tank on WIP / FG Rack (成品入库)",
                    "duration": aux.wip_unload_s,
                    "kind": "op2",
                })

    # 3) 多机看管时，自动补充工位间行走时间
    for op_id, s_list in op_to_stations.items():
        if len(s_list) <= 1 or aux.walk_between_stations_s <= 0:
            continue
        for pos, s_idx in enumerate(s_list):
            next_idx = s_list[(pos + 1) % len(s_list)]
            # 镜像站连做两箱质检的末站已自带走动返回，避免重复加
            if (
                pos == len(s_list) - 1
                and physical_defs[s_idx]["mirror_role"] == "mirror"
                and s_list[0] == s_idx - 1
            ):
                continue
            ext_tasks_by_station[s_idx].append({
                "name": f"Walk to {physical_defs[next_idx]['name']} (工位间行走)",
                "duration": aux.walk_between_stations_s,
                "kind": "op1",
            })

    # 4) 正式逐工位秒级仿真
    simulated_stations = []
    for idx, pdef in enumerate(physical_defs):
        sim = _simulate_single_station(
            station_index=idx + 1,
            station_name=pdef["name"],
            mirror_count=pdef["mirror_count"],
            mirror_role=pdef["mirror_role"],
            operator_id=operator_assignments[idx],
            ops_with_batch=pdef["ops_with_batch"],
            aux=aux,
            flags=flags,
            external_op_tasks=ext_tasks_by_station[idx],
        )
        simulated_stations.append(sim)

    # 5) 汇总操作工负荷与跨站巡回校验
    operators_summary = []
    for op_id in sorted(op_to_stations.keys()):
        s_list = op_to_stations[op_id]
        st_objs = [simulated_stations[i] for i in s_list]
        # 如果该操作工看管的全部是 mirror_count=2 的镜像站，则基准大周期 = 2 * target_ct（出 2 件）；否则按单件折算
        all_mirror2 = all(st["mirror_count"] == 2 for st in st_objs)
        if all_mirror2:
            cycle_base = req.target_ct * 2.0
            total_in_cycle = sum(st["operator_total_s"] for st in st_objs)
            per_part_s = total_in_cycle / 2.0
        else:
            cycle_base = req.target_ct
            total_in_cycle = sum(st["operator_total_s"] / st["mirror_count"] for st in st_objs)
            per_part_s = total_in_cycle

        workload_pct = (total_in_cycle / cycle_base * 100.0) if cycle_base > 0 else 0.0
        limit_s = cycle_base * (req.max_workload_pct / 100.0)

        # 构建 2 周期连续巡回时间轴片段，便于前端可视化校验无撞车
        patrol_segments = []
        cursor = 0.0
        for cycle_no in (1, 2):
            cycle_start = (cycle_no - 1) * cycle_base
            cursor = max(cursor, cycle_start)
            for st in st_objs:
                for step in st["steps"]:
                    if step["actor"] != "OP":
                        continue
                    seg_start = cursor
                    seg_stop = cursor + step["cycle_time"]
                    patrol_segments.append({
                        "cycle": cycle_no,
                        "station_name": st["name"],
                        "step_name": step["name"],
                        "phase": step["phase"],
                        "start": _round1(seg_start),
                        "stop": _round1(seg_stop),
                        "duration": step["cycle_time"],
                    })
                    cursor = seg_stop

        operators_summary.append({
            "operator_id": op_id,
            "label": f"OP{op_id}#",
            "stations": [st["name"] for st in st_objs],
            "station_indices": [st["station_index"] for st in st_objs],
            "cycle_base_s": _round1(cycle_base),
            "total_time_in_cycle_s": _round1(total_in_cycle),
            "per_part_time_s": _round1(per_part_s),
            "limit_s": _round1(limit_s),
            "workload_pct": _round1(workload_pct),
            "status": "ok" if workload_pct <= req.max_workload_pct else "overload",
            "patrol_segments": patrol_segments,
        })

    # 6) 整线 KPI 汇总
    line_actual_ct = max((st["effective_ct_s"] for st in simulated_stations), default=0.0)
    bottleneck_station = max(simulated_stations, key=lambda st: st["effective_ct_s"])
    actual_uph = 3600.0 / line_actual_ct if line_actual_ct > 0 else 0.0
    target_uph = 3600.0 / req.target_ct if req.target_ct > 0 else 0.0

    total_per_part_op_s = sum(op["per_part_time_s"] for op in operators_summary)
    actual_operators = len(operators_summary)
    max_op_workload = max((op["workload_pct"] for op in operators_summary), default=0.0)
    avg_op_workload = (total_per_part_op_s / (req.target_ct * actual_operators) * 100.0) if actual_operators > 0 else 0.0
    max_add_value_pct = max((st["machine_add_value_pct"] for st in simulated_stations), default=0.0)
    avg_add_value_pct = sum(st["machine_add_value_pct"] for st in simulated_stations) / len(simulated_stations) if simulated_stations else 0.0

    # 7) 生成智能诊断与一键破局建议
    diagnostics = _generate_diagnostics(
        req=req,
        stations=simulated_stations,
        operators=operators_summary,
        line_actual_ct=line_actual_ct,
        max_op_workload=max_op_workload,
        avg_add_value_pct=avg_add_value_pct,
        max_add_value_pct=max_add_value_pct,
    )

    kr1_pass = max_op_workload <= req.max_workload_pct and actual_operators <= req.max_operators
    kr2_pass = max_add_value_pct >= req.target_add_value_pct
    kr3_pass = line_actual_ct <= req.target_ct + 0.05

    return {
        "project_name": req.project_name,
        "plant": req.plant,
        "line_type": req.line_type,
        "summary": {
            "target_ct_s": _round1(req.target_ct),
            "target_uph": _round1(target_uph),
            "line_actual_ct_s": _round1(line_actual_ct),
            "actual_uph": _round1(actual_uph),
            "bottleneck_station": bottleneck_station["name"],
            "physical_station_count": len(simulated_stations),
            "mirror_pair_count": sum(1 for st in simulated_stations if st["mirror_role"] == "mirror"),
            "max_operators": req.max_operators,
            "actual_operators": actual_operators,
            "per_part_operator_s": _round1(total_per_part_op_s),
            "max_workload_pct": _round1(max_op_workload),
            "avg_workload_pct": _round1(avg_op_workload),
            "max_workload_limit_pct": _round1(req.max_workload_pct),
            "max_machine_add_value_pct": _round1(max_add_value_pct),
            "avg_machine_add_value_pct": _round1(avg_add_value_pct),
            "target_add_value_pct": _round1(req.target_add_value_pct),
            "kr1_pass": kr1_pass,
            "kr2_pass": kr2_pass,
            "kr3_pass": kr3_pass,
            "overall_feasible": kr1_pass and kr3_pass,
        },
        "stations": simulated_stations,
        "operators": operators_summary,
        "diagnostics": diagnostics,
        "effective_operations": [op.model_dump() for op in ops],
        "opt_flags": flags.model_dump(),
    }


def _optimize_operator_partition(
    *,
    blocks: list[list[int]],
    physical_defs: list[dict[str, Any]],
    prelim_in_op: list[float],
    aux: FcAuxParams,
    qc_time: float,
    target_ct: float,
    max_operators: int,
    max_workload_pct: float,
) -> list[int]:
    """将连续的逻辑工位块切分给 1..max_operators 名操作工，最小化最大单人负荷率。"""
    n_blocks = len(blocks)
    n_phys = len(physical_defs)
    if n_blocks == 1:
        return [1] * n_phys

    # 估算每个逻辑块的单件等效人工耗时
    block_per_part_s: list[float] = []
    for b_idx, st_indices in enumerate(blocks):
        s_total = 0.0
        for s_i in st_indices:
            mc = physical_defs[s_i]["mirror_count"]
            s_total += prelim_in_op[s_i] / mc
        if b_idx == 0:
            s_total += aux.wip_load_s
        if b_idx == n_blocks - 1:
            s_total += qc_time + aux.wip_unload_s
            if len(st_indices) == 2:
                s_total += (aux.buffer_transfer_s + aux.qc_walk_s) / 2.0
        # 块内多站行走
        if len(st_indices) > 1:
            s_total += aux.walk_between_stations_s * len(st_indices) / 2.0
        block_per_part_s.append(s_total)

    max_k = min(max_operators, n_blocks)
    best_assign: list[int] | None = None

    # 依次尝试 k = 1 .. max_k，找到首个满足负荷红线的最少人数；若都不满足则返回 max_k 的最均衡划分
    for k in range(1, max_k + 1):
        # 动态规划/枚举切分点（n_blocks <= 10，组合数极小，可直接精确枚举！）
        best_k_peak = float("inf")
        best_k_splits: tuple[int, ...] = ()

        def dfs(start: int, rem: int, cuts: list[int]) -> None:
            nonlocal best_k_peak, best_k_splits
            if rem == 1:
                seg_load = sum(block_per_part_s[start:n_blocks])
                seg_stations = sum(len(blocks[b]) for b in range(start, n_blocks))
                if seg_stations > 1 and not (n_blocks - start == 1 and len(blocks[start]) == 2):
                    seg_load += aux.walk_between_stations_s * (n_blocks - start)
                peak = max([seg_load] + cuts)
                if peak < best_k_peak:
                    best_k_peak = peak
                    best_k_splits = tuple(range(0))  # placeholder overwritten below
                return
            for end in range(start + 1, n_blocks - rem + 2):
                seg_load = sum(block_per_part_s[start:end])
                if end - start > 1:
                    seg_load += aux.walk_between_stations_s * (end - start)
                dfs(end, rem - 1, cuts + [seg_load])

        # 更直接地记录具体分组边界
        best_groups: list[tuple[int, int]] = []
        best_peak = float("inf")

        def search(start: int, rem: int, groups: list[tuple[int, int]], cur_peak: float) -> None:
            nonlocal best_peak, best_groups
            if cur_peak >= best_peak:
                return
            if rem == 1:
                g = (start, n_blocks)
                seg = sum(block_per_part_s[start:n_blocks])
                if n_blocks - start > 1:
                    seg += aux.walk_between_stations_s * (n_blocks - start)
                pk = max(cur_peak, seg)
                if pk < best_peak:
                    best_peak = pk
                    best_groups = groups + [g]
                return
            for end in range(start + 1, n_blocks - rem + 2):
                seg = sum(block_per_part_s[start:end])
                if end - start > 1:
                    seg += aux.walk_between_stations_s * (end - start)
                search(end, rem - 1, groups + [(start, end)], max(cur_peak, seg))

        search(0, k, [], 0.0)
        assign = [1] * n_phys
        for op_idx, (b_start, b_end) in enumerate(best_groups, start=1):
            for b in range(b_start, b_end):
                for s_i in blocks[b]:
                    assign[s_i] = op_idx

        best_assign = assign
        peak_pct = (best_peak / target_ct * 100.0) if target_ct > 0 else 999.0
        if peak_pct <= max_workload_pct:
            return assign

    return best_assign if best_assign is not None else [1] * n_phys


def _generate_diagnostics(
    *,
    req: FcSolveRequest,
    stations: list[dict[str, Any]],
    operators: list[dict[str, Any]],
    line_actual_ct: float,
    max_op_workload: float,
    avg_add_value_pct: float,
    max_add_value_pct: float,
) -> list[dict[str, Any]]:
    tips: list[dict[str, Any]] = []
    flags = req.opt_flags

    if line_actual_ct > req.target_ct + 0.05:
        gap = _round1(line_actual_ct - req.target_ct)
        bn = max(stations, key=lambda s: s["effective_ct_s"])
        tips.append({
            "severity": "error",
            "code": "CT_EXCEEDED",
            "title": f"整线节拍超标 {gap}s（瓶颈：{bn['name']} 等效 {bn['effective_ct_s']}s > 目标 {req.target_ct}s）",
            "detail": "可通过允许瓶颈工位镜像并联、启用机外 Nest 预装或压缩扫码/预取料空走来达标。",
            "action_label": "开启瓶颈镜像并联" if not flags.allow_mirror_station else "开启扫码并行 + 振动盘预取",
            "action_patch": {"allow_mirror_station": True} if not flags.allow_mirror_station else {"parallel_scan_with_clamp": True, "bowl_pre_pick": True},
        })

    for op in operators:
        if op["workload_pct"] > req.max_workload_pct:
            over_s = _round1(op["total_time_in_cycle_s"] - op["limit_s"])
            tips.append({
                "severity": "error",
                "code": "OP_OVERLOAD",
                "title": f"{op['label']} 负荷超红线（{op['workload_pct']}% > {req.max_workload_pct}%，超出 {over_s}s）",
                "detail": "该操作工在周期内人工负荷过高，建议启用在线检测压减质检工时，或放宽操作工人数上限。",
                "action_label": "开启在线检测压减质检" if not flags.reduce_qc_with_inline_check else "操作工人数 +1",
                "action_patch": {"reduce_qc_with_inline_check": True} if not flags.reduce_qc_with_inline_check else {"max_operators": req.max_operators + 1},
            })
        elif op["workload_pct"] > 80.0 and not flags.reduce_qc_with_inline_check:
            tips.append({
                "severity": "warning",
                "code": "OP_TIGHT",
                "title": f"{op['label']} 负荷偏紧（{op['workload_pct']}%，建议内控 ≤ 80%）",
                "detail": "虽满足 90% 上限但抗异常波动余量不足，可通过过程防错/在线监控替代部分人工目检来降负荷。",
                "action_label": "启用在线监控减质检",
                "action_patch": {"reduce_qc_with_inline_check": True},
            })

    if max_add_value_pct < req.target_add_value_pct:
        if not flags.external_nest_for_small:
            tips.append({
                "severity": "warning",
                "code": "LOW_ADD_VALUE",
                "title": f"设备增值率未达 {_round1(req.target_add_value_pct)}%（当前最高 {_round1(max_add_value_pct)}%，平均 {_round1(avg_add_value_pct)}%）",
                "detail": "机内人工装小件导致设备停机等料时间较长，启用机外 Nest 预装可将小件上料转为机外并行，显著拉升增值率。",
                "action_label": "启用机外 Nest 预装",
                "action_patch": {"external_nest_for_small": True},
            })
        elif not flags.parallel_scan_with_clamp or not flags.bowl_pre_pick:
            tips.append({
                "severity": "info",
                "code": "AUX_PARALLEL",
                "title": f"可进一步压减非增值辅助时间（当前平均增值率 {_round1(avg_add_value_pct)}%）",
                "detail": "通过改 PLC 程序让固定扫码与夹紧同步、振动盘在换箱期提前预取料，可零成本压缩单站 CT。",
                "action_label": "开启扫码并行 + 振动盘预取",
                "action_patch": {"parallel_scan_with_clamp": True, "bowl_pre_pick": True},
            })

    if not flags.merge_fsu_notching and any("notch" in s["name"].lower() for st in stations for s in st["operations"]):
        tips.append({
            "severity": "info",
            "code": "COMPOSITE_TOOL",
            "title": "潜在工艺降本：FSU + Notching 复合刀头一次成型",
            "detail": "油泵大口与防错缺口位于同一位置，合并后可省去一套 Notching 滑台及 16s 动作时间。",
            "action_label": "尝试 FSU+Notching 复合",
            "action_patch": {"merge_fsu_notching": True},
        })

    if not tips:
        tips.append({
            "severity": "success",
            "code": "ALL_GOOD",
            "title": "方案全面达标！节拍、人员负荷与设备增值率均满足目标要求。",
            "detail": "可直接导出标准 Excel 报表，或在宏观分配表中继续手工微调验证细节。",
            "action_label": None,
            "action_patch": None,
        })
    return tips


# ==============================================================================
# 6. 对外主入口：自动求解（输出主方案 + 对比方案） & 手动微调重算
# ==============================================================================
def _expand_logical_to_physical(logical_stations: list[dict[str, Any]]) -> list[dict[str, Any]]:
    physical_defs: list[dict[str, Any]] = []
    st_num = 1
    for l_st in logical_stations:
        mc = l_st["mirror_count"]
        if mc == 2:
            physical_defs.append({
                "name": f"ST#{st_num}",
                "mirror_count": 2,
                "mirror_role": "primary",
                "ops_with_batch": l_st["ops_with_batch"],
            })
            physical_defs.append({
                "name": f"ST#{st_num + 1} (Mirror)",
                "mirror_count": 2,
                "mirror_role": "mirror",
                "ops_with_batch": l_st["ops_with_batch"],
            })
            st_num += 2
        else:
            physical_defs.append({
                "name": f"ST#{st_num}",
                "mirror_count": 1,
                "mirror_role": "single",
                "ops_with_batch": l_st["ops_with_batch"],
            })
            st_num += 1
    return physical_defs


def solve_fc_timestudy(req: FcSolveRequest) -> dict[str, Any]:
    """
    底层自动寻优主入口：将全部工程优化逻辑（自动分站、瓶颈镜像并联、PLC 扫码/预取并行、
    机外 Nest 人机解耦、操作工连续分区与外业塞窗）内嵌到底层，一次生成多套候选方案供对比应用。
    """
    # 1. 标准基准最优方案（严格按当前工艺与人工输入，底层自动决策镜像并联、分站与操作工分区）
    base_req = req.model_copy(deep=True)
    base_req.opt_flags.allow_mirror_station = True
    base_ops = _preprocess_operations(base_req.operations, base_req.opt_flags)
    base_logical = _solve_logical_stations(base_req, base_ops)
    primary_plan = _build_full_plan_from_physical_layout(
        base_req, base_ops, _expand_logical_to_physical(base_logical)
    )

    candidates: list[dict[str, Any]] = [
        {
            "key": "standard_optimal",
            "label": "方案 1 · 标准基准最优解",
            "subtitle": "严格遵循当前工艺与人工参数，底层自动完成分站、镜像并联与操作工均衡分区",
            "badge": "标准基准",
            "plan": primary_plan,
        }
    ]

    def _plan_signature(p: dict[str, Any]) -> tuple:
        s = p["summary"]
        return (s["line_actual_ct_s"], s["physical_station_count"], s["actual_operators"], s["max_workload_pct"], s["avg_machine_add_value_pct"])

    seen_sigs = {_plan_signature(primary_plan)}

    # 2. PLC 时序协同优化方案（零硬件改造：自动挖掘扫码与夹紧同步、振动盘换箱期预取料）
    plc_req = req.model_copy(deep=True)
    plc_req.opt_flags.allow_mirror_station = True
    plc_req.opt_flags.parallel_scan_with_clamp = True
    plc_req.opt_flags.bowl_pre_pick = True
    plc_ops = _preprocess_operations(plc_req.operations, plc_req.opt_flags)
    plc_logical = _solve_logical_stations(plc_req, plc_ops)
    plc_plan = _build_full_plan_from_physical_layout(
        plc_req, plc_ops, _expand_logical_to_physical(plc_logical)
    )
    if _plan_signature(plc_plan) not in seen_sigs:
        seen_sigs.add(_plan_signature(plc_plan))
        candidates.append({
            "key": "plc_parallel",
            "label": "方案 2 · PLC 时序协同优化解",
            "subtitle": "零硬件改动：底层自动将固定扫码与夹紧同步、振动盘在换箱空窗提前预取料",
            "badge": "低成本提效",
            "plan": plc_plan,
        })

    # 3. 高效人机解耦方案（底层自动评估引入机外 Nest 预装，压缩机内停机等待并拉升设备增值率）
    nest_req = req.model_copy(deep=True)
    nest_req.opt_flags.allow_mirror_station = True
    nest_req.opt_flags.parallel_scan_with_clamp = True
    nest_req.opt_flags.bowl_pre_pick = True
    nest_req.opt_flags.external_nest_for_small = True
    nest_ops = _preprocess_operations(nest_req.operations, nest_req.opt_flags)
    nest_logical = _solve_logical_stations(nest_req, nest_ops)
    nest_plan = _build_full_plan_from_physical_layout(
        nest_req, nest_ops, _expand_logical_to_physical(nest_logical)
    )
    if _plan_signature(nest_plan) not in seen_sigs:
        seen_sigs.add(_plan_signature(nest_plan))
        candidates.append({
            "key": "nest_decoupled",
            "label": "方案 3 · 机外 Nest 高效解耦解",
            "subtitle": "底层自动将小件人工上料移至机外 Nest 与设备加工并行，最大化产能与设备增值率",
            "badge": "高产能/高增值",
            "plan": nest_plan,
        })

    # 选出最佳推荐方案：优先选整体达标（overall_feasible）且最贴合基准/节拍最优的方案
    best_plan = primary_plan
    for c in candidates:
        if c["plan"]["summary"]["overall_feasible"]:
            if not best_plan["summary"]["overall_feasible"] or c["key"] == "standard_optimal":
                best_plan = c["plan"]
                c["recommended"] = True
                break
    else:
        candidates[-1]["recommended"] = True
        best_plan = candidates[-1]["plan"]

    return {
        "primary": best_plan,
        "alternatives": candidates,
    }


def evaluate_manual_plan(eval_req: FcEvaluateRequest) -> dict[str, Any]:
    """用户手工拖拽/改派工位、批次或操作工后，实时重算秒级交互时序与 KPI。"""
    req = eval_req.base
    ops = _preprocess_operations(req.operations, req.opt_flags)
    op_map = {op.id: op for op in ops}

    physical_defs: list[dict[str, Any]] = []
    op_assignments: list[int] = []

    sorted_overrides = sorted(eval_req.stations, key=lambda x: x.station_index)
    # 识别镜像配对
    for idx, ov in enumerate(sorted_overrides):
        ops_with_batch: list[tuple[FcOperationInput, int]] = []
        for item in ov.op_assignments:
            oid = item.get("op_id")
            batch = item.get("batch", 1)
            if oid in op_map:
                ops_with_batch.append((op_map[oid], max(1, min(4, int(batch)))))
        if not ops_with_batch:
            continue
        mc = ov.mirror_count
        role: Literal["single", "primary", "mirror"] = "single"
        if mc == 2:
            # 判断是成对中的主站还是镜像站
            is_second = (
                len(physical_defs) > 0
                and physical_defs[-1]["mirror_role"] == "primary"
                and {o.id for o, _ in physical_defs[-1]["ops_with_batch"]} == {o.id for o, _ in ops_with_batch}
            )
            role = "mirror" if is_second else "primary"
        physical_defs.append({
            "name": ov.name or f"ST#{len(physical_defs) + 1}" + (" (Mirror)" if role == "mirror" else ""),
            "mirror_count": mc,
            "mirror_role": role,
            "ops_with_batch": ops_with_batch,
        })
        op_assignments.append(ov.operator_id)

    if not physical_defs:
        return solve_fc_timestudy(req)["primary"]

    return _build_full_plan_from_physical_layout(req, ops, physical_defs, operator_assignments=op_assignments)
