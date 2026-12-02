import csv
import re
from collections import defaultdict
from decimal import Decimal
from io import BytesIO, StringIO
from urllib.parse import quote

from fastapi import APIRouter, Depends
from fastapi.responses import Response
from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter, quote_sheetname
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.worksheet.datavalidation import DataValidation
from sqlalchemy import select
from sqlalchemy.orm import Session

from .auth import current_user, get_db
from .balance_routes import get_candidate, get_run, run_baseline
from .catalog import CATEGORY_ORDER, search_operations
from .common import fail, get_or_404
from .imports import HEADERS, TEMPLATE_SHEET
from .cycle import MODEL_VERSION
from .cycle_time_export import balance_comparison_workbook, cycle_time_workbook
from .models import Category, Operation, Project
from .projects import details, version_detail
from .schemas import OperationSelection

router = APIRouter(dependencies=[Depends(current_user)])
RESOURCE_LABEL = {"OPERATOR": "人工（OP）", "MACHINE": "机器（M）"}
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

def download(data, content_type, filename):
    return Response(data, media_type=content_type, headers={
        "Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename, safe='')}"
    })

def number_format(value, pattern):
    if pattern == "0.###" and value == int(value):
        return "0"
    return pattern

def write_sheet(book, title, headers, rows, formats=None):
    sheet = book.create_sheet(title)
    sheet.append(headers)
    for cell in sheet[1]:
        cell.fill = PatternFill("solid", fgColor="17345D")
        cell.font = Font(name="Microsoft YaHei", bold=True, color="FFFFFF")
        cell.alignment = Alignment(vertical="center")
    sheet.row_dimensions[1].height = 25
    sheet.freeze_panes = "A2"
    widths = [len(str(label)) * 2 + 4 for label in headers]
    for values in rows:
        sheet.append([ILLEGAL_CHARACTERS_RE.sub("", value) if isinstance(value, str) else value for value in values])
        for cell in sheet[sheet.max_row]:
            value = cell.value
            if isinstance(value, str):
                cell.data_type = "s"
                widths[cell.column - 1] = max(widths[cell.column - 1], len(value) + 4)
            cell.font = Font(name="Microsoft YaHei", color="17345D")
            cell.alignment = Alignment(vertical="center", wrap_text=True)
            if formats and cell.column in formats and isinstance(value, (float, int, Decimal)):
                cell.number_format = number_format(value, formats[cell.column])
            if cell.row % 2 == 0:
                cell.fill = PatternFill("solid", fgColor="F0F5FC")
    for i, width in enumerate(widths, 1):
        sheet.column_dimensions[get_column_letter(i)].width = min(58, max(14, width))
    sheet.auto_filter.ref = sheet.dimensions
    return sheet

def xlsx(book, filename):
    stream = BytesIO()
    book.save(stream)
    return download(stream.getvalue(), XLSX, filename)

def workbook():
    book = Workbook()
    book.remove(book.active)
    return book

@router.get("/operations/template")
def template(db: Session = Depends(get_db)):
    categories = db.scalars(select(Category).where(Category.active.is_(True)).order_by(*CATEGORY_ORDER)).all()
    book = workbook()
    data = write_sheet(book, TEMPLATE_SHEET, HEADERS, [])
    for col, width in zip("ABCDEFG", (16, 29, 34, 25, 24, 34, 12)):
        data.column_dimensions[col].width = width
    for col in ("A", "B"):
        data.column_dimensions[col].number_format = "@"
    data.column_dimensions["E"].number_format = "0.000"
    data.freeze_panes = "C2"
    notes = write_sheet(book, "填写说明", ("字段", "填写方式"), [
        ("录入位置", "请在「标准工时库」工作表第 2 行起填写，每行一道工序。"),
        ("类别", "必填。可从下拉选择已有分类编码。填写全新编码时，系统随有效工序建立分类。"),
        ("工序编号", "必填，全库唯一。编号列已设为文本，可保留前导零。"),
        ("原始工序名称", "必填。中文名称和备注可留空。"),
        ("最终标准工时（秒）", "必填。填写大于 0 的数值，最多三位小数，例如 12.345。"),
        ("状态", "可选「启用」或「停用」，留空默认启用。"),
        ("导入方式", "在标准工时库点击「导入工时」，上传后先预览，再确认写入。"),
        ("已有工序编号", "默认跳过。需要更新时，在导入窗口勾选允许更新。"),
    ])
    notes.column_dimensions["A"].width = 25
    notes.column_dimensions["B"].width = 65
    notes.auto_filter.ref = None
    for row in range(2, notes.max_row + 1):
        notes.row_dimensions[row].height = 33
    category_sheet = write_sheet(book, "可用工序分类", ("分类编码", "显示名称", "排序"),
                                 [(item.code, item.name, item.sort_order) for item in categories])

    if categories:
        source = f"{quote_sheetname(category_sheet.title)}!$A$2:$A${len(categories) + 1}"
        book.defined_names.add(DefinedName("ActiveCategoryCodes", attr_text=source))
        category_list = DataValidation(type="list", formula1="ActiveCategoryCodes", allow_blank=True)
        data.add_data_validation(category_list)
        category_list.add("A2:A1048576")

    seconds = DataValidation(type="custom", formula1="AND(ISNUMBER(E2),E2>0,E2<=999999999.999,E2=ROUND(E2,3))",
                             allow_blank=True, showErrorMessage=True, errorTitle="工时格式有误",
                             error="请输入大于 0 且最多三位小数的工时（秒）。")
    status = DataValidation(type="list", formula1='"启用,停用"', allow_blank=True, showErrorMessage=True,
                            errorTitle="状态有误", error="请选择启用或停用。")
    for rule, cells in ((seconds, "E2:E1048576"), (status, "G2:G1048576")):
        data.add_data_validation(rule)
        rule.add(cells)
    return xlsx(book, "标准工时导入模板.xlsx")

@router.get("/operations/export")
def export_operations(format: str = "xlsx", q: str = "", category_id: int | None = None, status: str = "all",
                      sort: str = "code", direction: str = "asc", db: Session = Depends(get_db)):
    query = search_operations(db, q, category_id, status, sort, direction)
    return operations_file(db.execute(query), format, "标准工时库")

@router.post("/operations/export")
def export_selected_operations(body: OperationSelection, format: str = "xlsx", sort: str = "code",
                               direction: str = "asc", db: Session = Depends(get_db)):
    ids = set(body.ids)
    query = search_operations(db, sort=sort, direction=direction).where(Operation.id.in_(ids))
    selected = db.execute(query).all()
    if len(selected) != len(ids):
        fail("部分所选工序已不存在，请刷新后重新选择", 409)
    return operations_file(selected, format, "标准工时库-已选")

def operations_file(records, format, name):
    rows = [
        (category.code, op.code, op.name, op.name_zh,
         op.seconds, op.remark, "启用" if op.active else "停用")
        for op, category in records
    ]
    if format == "csv":
        stream = StringIO(newline="")
        writer = csv.writer(stream)
        writer.writerow(HEADERS)
        writer.writerows(tuple("'" + value if isinstance(value, str) and value.startswith(("=", "+", "-", "@", "\t", "\r"))
                               else value for value in row) for row in rows)
        return download(stream.getvalue().encode("utf-8-sig"), "text/csv", f"{name}.csv")
    if format != "xlsx":
        fail("导出格式应为 xlsx 或 csv")
    book = workbook()
    write_sheet(book, TEMPLATE_SHEET, HEADERS, rows, {5: "0.###"})
    return xlsx(book, f"{name}.xlsx")

def decimal(value):
    return Decimal(value) if value is not None else None

def execution_text(row, result, mixed):
    if not result.get("model_version"):
        return "旧版计算口径"
    predecessors = row.get("predecessors")
    if predecessors:
        return "等待工序 " + "、".join(map(str, predecessors))
    if predecessors == []:
        return "无指定前序"
    if result["model_version"] == MODEL_VERSION and mixed:
        return "默认并行"
    return "待确认" if row["sequence"] in result.get("pending_relations", {}).get(row["station"], []) else "同资源按顺序"

def project_for_export(db, key, revision):
    project = get_or_404(db, Project, key, "项目")
    if revision is None or revision == project.revision:
        return details(db, project)
    record = version_detail(key, revision, db)
    return {**record["configuration"], "result": record["result"]}


@router.get("/projects/{key}/cycle-time/export")
def export_cycle_time(key: int, revision: int | None = None, db: Session = Depends(get_db)):
    project = project_for_export(db, key, revision)
    version = f'V{project["revision"]}'
    groups = (project.get("periodic") or {}).get("station_groups")
    book = cycle_time_workbook(project, project["result"], project["assignments"], groups,
                               f'{project["code"]} | Saved process configuration {version}')
    return xlsx(book, f'{project["code"]}-工艺配置-{version}.xlsx')

@router.get("/projects/{key}/balance/runs/{run_id}/candidates/{candidate_id}/export")
def export_balance_candidate(key: int, run_id: str, candidate_id: int, db: Session = Depends(get_db)):
    run = get_run(db, key, run_id)
    candidate = get_candidate(run, candidate_id, allow_pending=True)
    source = run.snapshot
    book = balance_comparison_workbook(source, run_baseline(run), candidate, f"V{run.source_revision}", run.id)
    project_name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', '_', source["name"]).strip().rstrip(". ") or source["code"]
    return xlsx(book, f'{project_name}-线平衡优化方案.xlsx')

@router.get("/projects/{key}/export")
def export_project(key: int, revision: int | None = None, db: Session = Depends(get_db)):
    project = project_for_export(db, key, revision)
    result = project["result"]
    book = workbook()
    summary = [
        ("项目编号", project["code"]), ("项目名称", project["name"]), ("产品型号", project["model"]),
        ("方案修订", project["revision"]), ("整体 CT（秒/件）", decimal(result["ct"])),
        ("整线 UPH（件/小时）", decimal(result["uph"])), ("人工线平衡率", decimal(result["line_balance"])),
        ("参与操作人员", result["operator_count"]), ("目标 CT（秒/件）", decimal(project["target_ct"])),
        ("目标 UPH（件/小时）", decimal(result["target_uph"])), ("CT 差值（秒）", decimal(result["target_delta"])),
        ("初步目标达成", "—" if result["target_met"] is None else ("达成" if result["target_met"] else "未达成")),
        ("瓶颈工位", "、".join(result["bottleneck_stations"])), ("瓶颈操作员", "、".join(result["bottleneck_operators"])),
        ("约束", "跨工位共享资源 " + "、".join(result["shared_resources"]) if result.get("shared_resources")
         else ("跨工位共享人员为整线约束" if result["shared_constraint"] else "")),
        ("计算状态", result["message"] or "有效"), ("计算口径", result["model_note"] if result.get("model_version")
         else "历史结果沿用保存时的资源分类与计算口径。" + result["model_note"]),
        ("最高负荷机器", "、".join(result.get("bottleneck_machines", []))),
    ]
    groups = (project.get("periodic") or {}).get("station_groups")
    if groups:
        summary.append(("工作站数量", len(groups)))
    write_sheet(book, "项目汇总", ("指标", "结果"), summary)
    for row, fmt in {6: "0.###", 7: "0.00", 8: "0.00%", 10: "0.###", 11: "0.00", 12: "0.###"}.items():
        cell = book["项目汇总"].cell(row, 2)
        if cell.value is not None:
            cell.number_format = number_format(cell.value, fmt)
    resource_types = {item["code"]: item["resource_type"] for item in project["resources"]}
    station_resources = defaultdict(set)
    for row in project["assignments"]:
        station_resources[row["station"]].add(row["resource"])
    write_sheet(book, "工序配置明细", ("序号", "工位", "类别", "工序编号", "原始工序名称", "工时快照（秒）", "分配资源", "实际类型", "执行关系"),
                [(row["sequence"], row["station"], row["category"], row["code"], row["name"], decimal(row["seconds"]),
                  row["resource"], RESOURCE_LABEL[resource_types[row["resource"]]],
                  execution_text(row, result, len(station_resources[row["station"]]) > 1))
                 for row in project["assignments"]],
                {6: "0.###"})
    write_sheet(book, "工位 CT", ("工位", "工位 CT（秒）", "工位 UPH", "工序数", "瓶颈"),
                [(row["code"], decimal(row["ct"]), decimal(row["uph"]), row["count"], "是" if row["bottleneck"] else "")
                 for row in result["stations"]], {2: "0.###", 3: "0.00"})
    write_sheet(book, "操作员负荷", ("操作员", "工时（秒）", "利用率", "工序数", "瓶颈"),
                [(row["code"], decimal(row["workload"]), decimal(row["utilization"]), row["count"],
                  "是" if row["bottleneck"] else "") for row in result["operators"]], {2: "0.###", 3: "0.00%"})
    write_sheet(book, "引用工时与版本", ("序号", "工序编号快照", "工时快照（秒）", "基础工时版本", "版本说明"),
                [(row["sequence"], row["code"], decimal(row["seconds"]), row["operation_version"], "保存时引用的标准工时快照")
                 for row in project["assignments"]], {3: "0.###"})
    if result["machines"]:
        write_sheet(book, "机器负荷", ("机器", "机器工时（秒）", "工序数", "利用率"),
                    [(row["code"], decimal(row["workload"]), row["count"], decimal(row.get("utilization")))
                     for row in result["machines"]], {2: "0.###", 4: "0.00%"})
    if groups:
        write_sheet(book, "工作站与作业点", ("工作站", "原作业点"),
                    [(station, point) for station, points in groups.items() for point in points])
    if result.get("periodic_validated"):
        write_sheet(book, "周期作业排程", ("工序编号", "工作站", "原作业点", "执行资源", "开始（秒）", "用时（秒）"),
                    [(row["code"], row["station"], row["point"], row["resource"], decimal(row["start"]), decimal(row["seconds"]))
                     for row in result.get("schedule", ())], {5: "0.###", 6: "0.###"})
    return xlsx(book, f'{project["code"]}-标准工时计算报告.xlsx')

