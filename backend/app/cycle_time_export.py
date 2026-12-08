from copy import copy, deepcopy
from decimal import Decimal
from pathlib import Path

from openpyxl import load_workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.chart.data_source import NumData, NumVal, StrData, StrVal
from openpyxl.comments import Comment
from openpyxl.utils import get_column_letter, quote_sheetname


TEMPLATE = Path(__file__).with_name("assets") / "Cycle_Time_Calculation.xlsx"
SHEET = "Cycle Time Calculation"
SUMMARY_SLOTS = 10
LAST_OPERATION_ROW = 122
SECOND_FORMAT = "0.###"


def put(cell, value):
    if isinstance(value, str):
        cell.value = ILLEGAL_CHARACTERS_RE.sub("", value)
        cell.data_type = "s"
    else:
        cell.value = value


def number(value):
    return Decimal(str(value)) if value is not None else None


def extend_summary(sheet, first, extra, merged_columns=()):
    if not extra:
        return
    moved_merges = [copy(area) for area in sheet.merged_cells.ranges if area.min_row >= first]
    for area in moved_merges:
        sheet.unmerge_cells(str(area))
    sheet.insert_rows(first, extra)
    for area in moved_merges:
        area.shift(row_shift=extra)
        sheet.merge_cells(str(area))
    for row in range(first, first + extra):
        for column in range(9, 14):
            sheet.cell(row, column)._style = copy(sheet.cell(first - 1, column)._style)
        for start, end in merged_columns:
            sheet.merge_cells(start_row=row, end_row=row, start_column=start, end_column=end)


def chart_data(chart, helper, offset, rows, measure, target):
    # The reference workbook uses a separate data range for each native chart.
    series_values = ([number(row[measure]) for row in rows], [target] * len(rows))
    labels = [row["code"] for row in rows]
    for index, label in enumerate(labels, 1):
        put(helper.cell(index + 1, offset), label)
    prefix = quote_sheetname(helper.title)
    last = max(2, len(rows) + 1)
    label_column = get_column_letter(offset)
    for index, (series, values) in enumerate(zip(chart.series, series_values), 1):
        column = offset + index
        for row, value in enumerate(values, 2):
            helper.cell(row, column, value)
        letter = get_column_letter(column)
        series.cat.strRef.f = f"{prefix}!${label_column}$2:${label_column}${last}"
        series.cat.strRef.strCache = StrData(
            ptCount=len(labels), pt=[StrVal(idx=i, v=label) for i, label in enumerate(labels)],
        )
        series.val.numRef.f = f"{prefix}!${letter}$2:${letter}${last}"
        series.val.numRef.numCache = NumData(
            ptCount=len(values), pt=[NumVal(idx=i, v=value) for i, value in enumerate(values) if value is not None],
        )


def cycle_time_workbook(project, result, assignments, groups, description, *, validation=None):
    """Render saved calculation values in the reference Excel layout."""
    book = load_workbook(TEMPLATE)
    fill_cycle_time_sheet(book[SHEET], project, result, assignments, groups, description,
                          helper=book["Chart Helper"], validation=validation)
    return book


def balance_comparison_workbook(project, baseline, candidate, version, run_id, *, lang: str = "zh-CN"):
    english = lang == "en"
    before_label = "Before" if english else "优化前"
    after_label = "After" if english else "优化后"
    book = load_workbook(TEMPLATE)
    before = book[SHEET]
    after = book.copy_worksheet(before)
    before.title = before_label
    after.title = after_label
    book.remove(book["Chart Helper"])

    table = deepcopy(before.tables["StationOpsTable"])
    table.name = table.displayName = "OptimizedStationOpsTable"
    after.add_table(table)
    after.conditional_formatting = deepcopy(before.conditional_formatting)
    for chart in before._charts:
        after.add_chart(deepcopy(chart))

    source = f'{project["code"]} | {version} | Run {run_id}'
    baseline_groups = {station["code"]: station["points"] for station in baseline["stations"] if station.get("points")}
    fill_cycle_time_sheet(before, project, baseline, project["assignments"], baseline_groups, f"{source} | {before_label}")
    status = candidate["validation_status"]
    fill_cycle_time_sheet(after, project, candidate["result"], candidate["assignments"],
                          candidate.get("station_groups"), f'{source} | Candidate {candidate["id"]} | {status} | {after_label}',
                          validation=status)
    return book


def fill_cycle_time_sheet(sheet, project, result, assignments, groups, description, *, helper=None, validation=None):
    station_rows = result["stations"]
    operator_rows = result["operators"]
    station_extra = max(0, len(station_rows) - SUMMARY_SLOTS)
    operator_extra = max(0, len(operator_rows) - SUMMARY_SLOTS)
    shift = station_extra + operator_extra
    if shift:
        formats = [(str(area.sqref), rules) for area, rules in sheet.conditional_formatting._cf_rules.items()]
        for area, _ in formats:
            del sheet.conditional_formatting[area]
        extend_summary(sheet, 28, operator_extra, ((10, 11), (12, 13)))
        extend_summary(sheet, 13, station_extra)
        for area, rules in formats:
            if area == "J33:J34":
                area = f"J{33 + shift}:J{34 + shift}"
                for rule in rules:
                    rule.formula = [formula.replace("$33", f"${33 + shift}") for formula in rule.formula]
            else:
                area = area.replace("12", str(12 + station_extra))
            for rule in rules:
                sheet.conditional_formatting.add(area, rule)

    put(sheet["G1"], project["name"])
    station_for = {point: station for station, points in (groups or {}).items() for point in points}
    original_last = LAST_OPERATION_ROW + shift
    last = max(original_last, len(assignments) + 2)
    if last > original_last:
        sheet.unmerge_cells(start_row=original_last + 1, end_row=original_last + 1, start_column=1, end_column=7)
        for row in range(original_last + 1, last + 1):
            for col in range(1, 8):
                sheet.cell(row, col)._style = copy(sheet.cell(original_last, col)._style)
        sheet.merge_cells(start_row=last + 1, end_row=last + 1, start_column=1, end_column=7)
    table, = sheet.tables.values()
    table.ref = f"A2:G{last}"
    if table.autoFilter is not None:
        table.autoFilter.ref = table.ref

    errors = result.get("errors", {})
    for row, assignment in enumerate(assignments, 3):
        point = assignment["station"]
        station = station_for.get(point, point)
        phases = assignment.get("phases") or ()
        resources = " / ".join(dict.fromkeys(phase["resource"] for phase in phases)) if phases else assignment["resource"]
        sequence = assignment["sequence"]
        checked = "Check required" if str(sequence) in errors or sequence in errors or validation == "PENDING" else None
        for column, value in enumerate((station, assignment["category"], assignment["code"], assignment["name"],
                                        number(assignment["seconds"]), resources, checked), 1):
            put(sheet.cell(row, column), value)
        sheet.cell(row, 5).number_format = SECOND_FORMAT
        if station != point:
            sheet.cell(row, 1).comment = Comment(f"Original work point: {point}", "Standard Time")

    for row, station in enumerate(station_rows, 3):
        for col, value in enumerate((station["code"], number(station["ct"]), number(station["uph"]),
                                     "Bottleneck" if station["bottleneck"] else None, station["count"]), 9):
            put(sheet.cell(row, col), value)
        sheet.cell(row, 10).number_format = SECOND_FORMAT
        sheet.cell(row, 11).number_format = "0.00"
    for row, operator in enumerate(operator_rows, 18 + station_extra):
        put(sheet.cell(row, 9), operator["code"])
        sheet.cell(row, 10, number(operator["workload"])).number_format = SECOND_FORMAT
        sheet.cell(row, 12, operator["count"])
    sheet.cell(14 + station_extra, 13, result["operator_count"])

    target = number(result.get("target_ct", project["target_ct"]))
    metrics = (number(result["line_balance"]), number(result["ct"]), number(result["uph"]),
               target, number(result["target_uph"]))
    for col, (value, fmt) in enumerate(zip(metrics, ("0.00%", SECOND_FORMAT, "0.00", SECOND_FORMAT, "0.00")), 9):
        sheet.cell(33 + shift, col, value).number_format = fmt
    sheet.cell(36 + shift, 9, "Workstation Number")
    sheet.cell(36 + shift, 9)._style = copy(sheet.cell(14 + station_extra, 12)._style)
    sheet.merge_cells(start_row=36 + shift, end_row=36 + shift, start_column=9, end_column=10)
    sheet.cell(36 + shift, 11, result.get("station_count", len(station_rows) if station_rows else len(project["stations"])))
    sheet.cell(36 + shift, 11)._style = copy(sheet.cell(14 + station_extra, 13)._style)
    sheet.cell(37 + shift, 9, "Workstation Balance Rate")._style = copy(sheet.cell(36 + shift, 9)._style)
    sheet.merge_cells(start_row=37 + shift, end_row=37 + shift, start_column=9, end_column=11)
    station_balance = sheet.cell(37 + shift, 12, number(result.get("station_balance")))
    station_balance._style = copy(sheet.cell(36 + shift, 11)._style)
    station_balance.number_format = "0.00%"
    if result.get("walking_seconds") is not None:
        sheet.cell(38 + shift, 9, "Operator Walking Time (s)")._style = copy(sheet.cell(36 + shift, 9)._style)
        sheet.merge_cells(start_row=38 + shift, end_row=38 + shift, start_column=9, end_column=11)
        walking = sheet.cell(38 + shift, 12, number(result["walking_seconds"]))
        walking._style = copy(sheet.cell(36 + shift, 11)._style)
        walking.number_format = SECOND_FORMAT

    put(sheet.cell(last + 1, 1), description)
    put(sheet.cell(last + 2, 1), "System calculation snapshot. Times shown in seconds. " + (result.get("message") or ""))
    offset = 1
    if helper is None:
        helper = sheet
        offset = 32  # AF:AM holds the chart series for this sheet only.
        sheet.column_dimensions.group("AF", "AM", hidden=True)
        for chart in sheet._charts:
            chart.visible_cells_only = False
    chart_data(sheet._charts[0], helper, offset, station_rows, "ct", target)
    chart_data(sheet._charts[1], helper, offset + 4, operator_rows, "workload", target)
