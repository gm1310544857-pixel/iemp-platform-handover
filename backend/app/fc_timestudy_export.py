from __future__ import annotations

from io import BytesIO
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter


THIN = Side(style="thin", color="D0DAE8")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
RED_SIDE = Side(style="medium", color="DC2626")

FILL_HEADER = PatternFill("solid", fgColor="0D2238")
FILL_SUBHEADER = PatternFill("solid", fgColor="E8F0FA")
FILL_SECTION = PatternFill("solid", fgColor="DCE8F8")
FILL_OP_IN = PatternFill("solid", fgColor="22C55E")      # 绿色：人工机内
FILL_OP_OUT = PatternFill("solid", fgColor="06B6D4")     # 青色：人工机外并行
FILL_MACH_AUX = PatternFill("solid", fgColor="94A3B8")   # 灰蓝：机器辅助
FILL_VALUE_ADD = PatternFill("solid", fgColor="2563EB")  # 亮蓝：增值加工
FILL_PASS = PatternFill("solid", fgColor="DCFCE7")
FILL_FAIL = PatternFill("solid", fgColor="FEE2E2")

FONT_HEADER = Font(name="Microsoft YaHei", size=10, bold=True, color="FFFFFF")
FONT_TITLE = Font(name="Microsoft YaHei", size=14, bold=True, color="0D2238")
FONT_BOLD = Font(name="Microsoft YaHei", size=10, bold=True, color="162B49")
FONT_NORMAL = Font(name="Microsoft YaHei", size=10, color="162B49")
FONT_TINY = Font(name="Arial", size=8, color="475569")


def build_fc_timestudy_workbook(plan: dict[str, Any]) -> BytesIO:
    """将求解出的 FC Time Study 方案导出为三页专业 Excel（Summary + 表1宏观矩阵 + 表2秒级甘特图）。"""
    wb = Workbook()
    _write_summary_sheet(wb.active, plan)
    _write_macro_sheet(wb.create_sheet("Macro Station Plan (表1)"), plan)
    _write_gantt_sheet(wb.create_sheet("Interaction & Gantt (表2)"), plan)

    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf


def _style_range(ws, min_row, max_row, min_col, max_col, *, font=None, fill=None, align=None, border=BORDER):
    for r in range(min_row, max_row + 1):
        for c in range(min_col, max_col + 1):
            cell = ws.cell(r, c)
            if font:
                cell.font = font
            if fill:
                cell.fill = fill
            if align:
                cell.alignment = align
            if border:
                cell.border = border


def _write_summary_sheet(ws, plan: dict[str, Any]) -> None:
    ws.title = "Summary & KPI"
    ws.views.sheetView[0].showGridLines = True
    s = plan["summary"]

    ws["A1"] = f"{plan.get('plant', '')} {plan.get('project_name', '')} - FC Time Study Summary"
    ws["A1"].font = FONT_TITLE

    meta = [
        ("项目名称", plan.get("project_name", ""), "KR 1# 人员负荷率上限", f"<= {s['max_workload_limit_pct']}%", f"{s['max_workload_pct']}%", s["kr1_pass"]),
        ("工厂 / 线型", f"{plan.get('plant', '')} / {plan.get('line_type', '')}", "KR 2# 设备增值率目标", f">= {s['target_add_value_pct']}%", f"{s['max_machine_add_value_pct']}%", s["kr2_pass"]),
        ("目标 CT / UPH", f"{s['target_ct_s']} s / {s['target_uph']} P/H", "KR 3# 实际节拍 / 产能", f"<= {s['target_ct_s']} s", f"{s['line_actual_ct_s']} s ({s['actual_uph']} P/H)", s["kr3_pass"]),
        ("物理工位数 / 操作工人数", f"{s['physical_station_count']} 站（含 {s['mirror_pair_count']} 对镜像）/ {s['actual_operators']} 人", "整线瓶颈工位", "-", s["bottleneck_station"], s["kr3_pass"]),
    ]

    headers = ["参数项", "设定/结果", "核心指标 (KR)", "目标要求", "方案实测", "判定"]
    for idx, h in enumerate(headers, start=1):
        ws.cell(3, idx, h)
    _style_range(ws, 3, 3, 1, 6, font=FONT_HEADER, fill=FILL_HEADER, align=Alignment(horizontal="center", vertical="center"))

    for r_idx, row_vals in enumerate(meta, start=4):
        for c_idx in range(1, 6):
            ws.cell(r_idx, c_idx, row_vals[c_idx - 1])
        passed = row_vals[5]
        ws.cell(r_idx, 6, "PASS" if passed else "NG")
        _style_range(ws, r_idx, r_idx, 1, 6, font=FONT_NORMAL, align=Alignment(vertical="center"))
        ws.cell(r_idx, 6).fill = FILL_PASS if passed else FILL_FAIL
        ws.cell(r_idx, 6).font = FONT_BOLD
        ws.cell(r_idx, 6).alignment = Alignment(horizontal="center", vertical="center")

    # 工位汇总表
    row = 10
    ws.cell(row, 1, "各工位节拍与增值率汇总").font = FONT_BOLD
    st_headers = ["工位", "并联倍数", "负责人员", "单站目标 CT (s)", "单站实际 CT (s)", "等效产线 CT (s)", "GAP (s)", "单站人工 (s)", "设备增值率 (%)"]
    row += 1
    for c_idx, h in enumerate(st_headers, start=1):
        ws.cell(row, c_idx, h)
    _style_range(ws, row, row, 1, len(st_headers), font=FONT_HEADER, fill=FILL_HEADER, align=Alignment(horizontal="center", vertical="center"))

    for st in plan["stations"]:
        row += 1
        st_target = round(s["target_ct_s"] * st["mirror_count"], 1)
        gap = round(st["station_ct_s"] - st_target, 1)
        vals = [
            st["name"],
            f"x{st['mirror_count']}",
            st["operator_label"],
            st_target,
            st["station_ct_s"],
            st["effective_ct_s"],
            gap if gap > 0 else 0,
            st["operator_total_s"],
            f"{st['machine_add_value_pct']}%",
        ]
        for c_idx, v in enumerate(vals, start=1):
            ws.cell(row, c_idx, v)
        _style_range(ws, row, row, 1, len(st_headers), font=FONT_NORMAL, align=Alignment(horizontal="center", vertical="center"))

    # 操作工负荷汇总
    row += 2
    ws.cell(row, 1, "各操作工巡回负荷汇总").font = FONT_BOLD
    op_headers = ["操作工", "负责工位", "基准周期 (s)", "周期内人工总时 (s)", "单件折算人工 (s)", "负荷上限 (s)", "负荷率 (%)", "判定"]
    row += 1
    for c_idx, h in enumerate(op_headers, start=1):
        ws.cell(row, c_idx, h)
    _style_range(ws, row, row, 1, len(op_headers), font=FONT_HEADER, fill=FILL_HEADER, align=Alignment(horizontal="center", vertical="center"))

    for op in plan["operators"]:
        row += 1
        vals = [
            op["label"],
            " + ".join(op["stations"]),
            op["cycle_base_s"],
            op["total_time_in_cycle_s"],
            op["per_part_time_s"],
            op["limit_s"],
            f"{op['workload_pct']}%",
            "OK" if op["status"] == "ok" else "OVERLOAD",
        ]
        for c_idx, v in enumerate(vals, start=1):
            ws.cell(row, c_idx, v)
        _style_range(ws, row, row, 1, len(op_headers), font=FONT_NORMAL, align=Alignment(horizontal="center", vertical="center"))
        ws.cell(row, 8).fill = FILL_PASS if op["status"] == "ok" else FILL_FAIL

    widths = [24, 28, 22, 18, 18, 16, 14, 16, 16]
    for i, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(i)].width = w


def _write_macro_sheet(ws, plan: dict[str, Any]) -> None:
    ws["A1"] = f"{plan.get('project_name', '')} - MACHINE TIME ANALYSIS & CONCEPTION (表1 宏观分配矩阵)"
    ws["A1"].font = FONT_TITLE

    stations = plan["stations"]
    ops = plan.get("effective_operations", [])

    # 表头行 3（工位分组），行 4（列标题）
    base_headers = ["ID", "OP 工艺名称", "类别", "加工面", "单元类型", "标准时间 (s)"]
    for c_idx, h in enumerate(base_headers, start=1):
        ws.cell(4, c_idx, h)
    _style_range(ws, 3, 4, 1, 6, font=FONT_HEADER, fill=FILL_HEADER, align=Alignment(horizontal="center", vertical="center"))

    # 每个工位占 3 列：Order | T#1 | T#2
    st_start_col = 7
    for idx, st in enumerate(stations):
        c0 = st_start_col + idx * 3
        ws.merge_cells(start_row=3, start_column=c0, end_row=3, end_column=c0 + 2)
        ws.cell(3, c0, f"{st['name']} ({st['operator_label']})")
        ws.cell(4, c0, "Order")
        ws.cell(4, c0 + 1, "T#1")
        ws.cell(4, c0 + 2, "T#2")
        _style_range(ws, 3, 4, c0, c0 + 2, font=FONT_HEADER, fill=FILL_HEADER, align=Alignment(horizontal="center", vertical="center"))

    # 建立 op_id -> {station_index: batch}
    op_assign_map: dict[int, dict[int, int]] = {}
    for st in stations:
        for sop in st["operations"]:
            op_assign_map.setdefault(sop["op_id"], {})[st["station_index"]] = sop["batch"]

    first_op_row = 5
    for r_offset, op in enumerate(ops):
        r = first_op_row + r_offset
        ws.cell(r, 1, op["id"])
        ws.cell(r, 2, op["name"])
        ws.cell(r, 3, op["category"].upper())
        ws.cell(r, 4, op["side"])
        ws.cell(r, 5, op["unit_type"])
        ws.cell(r, 6, op["process_time"])
        _style_range(ws, r, r, 1, 6, font=FONT_NORMAL, align=Alignment(vertical="center"))
        ws.cell(r, 1).alignment = Alignment(horizontal="center")
        ws.cell(r, 6).alignment = Alignment(horizontal="right")

        for idx, st in enumerate(stations):
            c0 = st_start_col + idx * 3
            batch = op_assign_map.get(op["id"], {}).get(st["station_index"])
            ord_col = get_column_letter(c0)
            ws.cell(r, c0, f"X{batch}" if batch else "")
            ws.cell(r, c0 + 1, f'=IF({ord_col}{r}="X1",$F{r},0)')
            ws.cell(r, c0 + 2, f'=IF({ord_col}{r}="X2",$F{r},0)')
            _style_range(ws, r, r, c0, c0 + 2, font=FONT_NORMAL, align=Alignment(horizontal="center", vertical="center"))

    last_op_row = first_op_row + len(ops) - 1

    # 汇总行（带真实 Excel MAX/SUM 公式）
    r_max = last_op_row + 1
    ws.cell(r_max, 2, "Max time per batch (s)")
    r_sub = r_max + 1
    ws.cell(r_sub, 2, "Sub-Total process time (s)")
    r_opin = r_sub + 1
    ws.cell(r_opin, 2, "Operator In-Station time (s)")
    r_opout = r_opin + 1
    ws.cell(r_opout, 2, "Operator Out-Station time (s)")
    r_ct = r_opout + 1
    ws.cell(r_ct, 2, "Station Total CT (s)")
    r_eff = r_ct + 1
    ws.cell(r_eff, 2, "Effective Line CT (s)")
    r_uph = r_eff + 1
    ws.cell(r_uph, 2, "Station UPH (P/H)")

    for idx, st in enumerate(stations):
        c0 = st_start_col + idx * 3
        c_t1 = get_column_letter(c0 + 1)
        c_t2 = get_column_letter(c0 + 2)
        ws.cell(r_max, c0 + 1, f"=MAX({c_t1}{first_op_row}:{c_t1}{last_op_row})")
        ws.cell(r_max, c0 + 2, f"=MAX({c_t2}{first_op_row}:{c_t2}{last_op_row})")
        ws.cell(r_sub, c0 + 1, f"={c_t1}{r_max}+{c_t2}{r_max}")
        ws.cell(r_opin, c0 + 1, st["op_in_station_s"])
        ws.cell(r_opout, c0 + 1, st["op_out_station_s"])
        ws.cell(r_ct, c0 + 1, st["station_ct_s"])
        ws.cell(r_eff, c0 + 1, f"={c_t1}{r_ct}/{st['mirror_count']}")
        ws.cell(r_uph, c0 + 1, f"=ROUND(3600/{c_t1}{r_eff},1)")

    _style_range(ws, r_max, r_uph, 1, st_start_col + len(stations) * 3 - 1, font=FONT_BOLD, fill=FILL_SUBHEADER, align=Alignment(horizontal="center", vertical="center"))
    for r in range(r_max, r_uph + 1):
        ws.cell(r, 2).alignment = Alignment(horizontal="left", vertical="center")

    ws.column_dimensions["A"].width = 6
    ws.column_dimensions["B"].width = 30
    ws.column_dimensions["C"].width = 10
    ws.column_dimensions["D"].width = 10
    ws.column_dimensions["E"].width = 16
    ws.column_dimensions["F"].width = 13
    for c in range(st_start_col, st_start_col + len(stations) * 3):
        ws.column_dimensions[get_column_letter(c)].width = 9


def _write_gantt_sheet(ws, plan: dict[str, Any]) -> None:
    s = plan["summary"]
    ws["A1"] = f"{plan.get('plant', '')} {plan.get('project_name', '')} - Operator & Machine Interaction Time Study (表2 秒级甘特图)"
    ws["A1"].font = FONT_TITLE

    max_sec = int(max(
        s["target_ct_s"] * 1.2,
        max((st["all_timeline_end_s"] for st in plan["stations"]), default=60) + 5,
    ))
    max_sec = min(max_sec, 180)

    # 表头
    fixed_headers = ["工位/人员", "执行者", "工序动作 / Operation", "OP Time 1", "OP Time 2", "Machine Time", "Cycle Time", "Start", "Stop", "关键路径"]
    gantt_start_col = len(fixed_headers) + 1
    for c_idx, h in enumerate(fixed_headers, start=1):
        ws.cell(3, c_idx, h)
    for sec in range(1, max_sec + 1):
        col = gantt_start_col + sec - 1
        ws.cell(3, col, sec)
        ws.column_dimensions[get_column_letter(col)].width = 2.6

    _style_range(ws, 3, 3, 1, gantt_start_col + max_sec - 1, font=FONT_HEADER, fill=FILL_HEADER, align=Alignment(horizontal="center", vertical="center"))

    row = 4
    for st in plan["stations"]:
        st_target = int(round(s["target_ct_s"] * st["mirror_count"]))
        # 工位标题行
        ws.cell(row, 1, st["name"])
        ws.cell(row, 2, st["operator_label"])
        ws.cell(row, 3, f"单站 CT = {st['station_ct_s']}s | 等效 = {st['effective_ct_s']}s | 增值率 = {st['machine_add_value_pct']}%")
        ws.cell(row, 4, st["op_in_station_s"])
        ws.cell(row, 5, st["op_out_station_s"])
        ws.cell(row, 9, st["station_ct_s"])
        _style_range(ws, row, row, 1, gantt_start_col + max_sec - 1, font=FONT_BOLD, fill=FILL_SECTION, align=Alignment(vertical="center"))
        row += 1

        for step in st["steps"]:
            ws.cell(row, 1, step["operator_label"])
            ws.cell(row, 2, step["actor"])
            ws.cell(row, 3, step["name"])
            ws.cell(row, 4, step["op_time_1"] if step["op_time_1"] > 0 else "")
            ws.cell(row, 5, step["op_time_2"] if step["op_time_2"] > 0 else "")
            ws.cell(row, 6, step["machine_time"] if step["machine_time"] > 0 else "")
            ws.cell(row, 7, step["cycle_time"])
            ws.cell(row, 8, step["start"])
            ws.cell(row, 9, f"=H{row}+G{row}")
            ws.cell(row, 10, "★" if step["is_critical"] else "")
            _style_range(ws, row, row, 1, len(fixed_headers), font=FONT_NORMAL, align=Alignment(vertical="center"))
            for cc in (1, 2, 4, 5, 6, 7, 8, 9, 10):
                ws.cell(row, cc).alignment = Alignment(horizontal="center", vertical="center")

            # 按秒填色绘制甘特条
            phase = step["phase"]
            bar_fill = (
                FILL_OP_IN if phase == "op_in"
                else FILL_OP_OUT if phase == "op_out"
                else FILL_VALUE_ADD if phase == "value_added"
                else FILL_MACH_AUX
            )
            st_s = step["start"]
            ed_s = step["stop"]
            for sec in range(1, max_sec + 1):
                col = gantt_start_col + sec - 1
                cell = ws.cell(row, col)
                cell.border = BORDER
                if sec > st_s and sec <= ed_s + 1e-6:
                    cell.fill = bar_fill
                if sec == st_target:
                    cell.border = Border(left=THIN, right=RED_SIDE, top=THIN, bottom=THIN)
            row += 1

        row += 1

    col_widths = [14, 10, 42, 10, 10, 12, 10, 8, 8, 9]
    for idx, w in enumerate(col_widths, start=1):
        ws.column_dimensions[get_column_letter(idx)].width = w
