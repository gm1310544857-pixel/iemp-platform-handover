import csv
from decimal import Decimal
from hashlib import sha256
from io import BytesIO, StringIO
import json
from pathlib import Path
from zipfile import ZipFile

from fastapi import APIRouter, Depends, Form, HTTPException, UploadFile
from openpyxl import load_workbook
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from .auth import get_db, require_module
from .catalog import apply_operation
from .common import commit, fail
from .models import Category, Operation
from .schemas import CategoryInput, OperationInput

ST_USER = require_module("standard-time")
router = APIRouter(prefix="/operations/import", dependencies=[Depends(ST_USER)])
TEMPLATE_SHEET = "标准工时库"
TEMPLATE_SHEET_EN = "Standard Time Library"
HEADERS = ("类别", "工序编号", "原始工序名称", "中文名称", "最终标准工时（秒）", "备注", "状态")
HEADERS_EN = ("Category", "Operation ID", "Operation Name", "Chinese Name", "Final Time(s)", "Comment", "Status")
KEYS = ("category", "code", "name", "name_zh", "seconds", "remark", "active")
SOURCE_HEADERS = dict(zip(
    ("Category", "Operation ID", "Operation Name", "Chinese Name", "Final Time(s)", "Comment", "Status"),
    KEYS,
))
HEADER_MAP = {**dict(zip(HEADERS, KEYS)), **dict(zip(KEYS, KEYS)), **SOURCE_HEADERS}

def string(value):
    return "" if value is None else str(value).strip()

def table_rows(rows, first_line=1):
    headers = [HEADER_MAP.get(string(value)) for value in next(rows, ())]
    required = {"category", "code", "name", "seconds"}
    if not required.issubset(headers):
        fail("文件缺少类别、工序编号、工序名称或最终标准工时列")
    return [(line, {key: value for key, value in zip(headers, row) if key})
            for line, row in enumerate(rows, first_line + 1)
            if any(string(value) for key, value in zip(headers, row) if key)]

def parse_file(filename, raw):
    suffix = Path(filename or "").suffix.lower()
    if suffix not in {".csv", ".xlsx", ".json"}:
        fail("请选择 .xlsx、.csv 或 .json 文件")
    try:
        if suffix == ".csv":
            return table_rows(iter(csv.reader(StringIO(raw.decode("utf-8-sig")), strict=True))), []
        if suffix == ".xlsx":
            with ZipFile(BytesIO(raw)) as archive:
                if sum(item.file_size for item in archive.infolist()) > 160_000_000:
                    fail("Excel 解压后体积超过限制")
            book = load_workbook(BytesIO(raw), read_only=True, data_only=True, keep_links=False)
            try:
                sheet = next((book[name] for name in ("Standard Time Database", TEMPLATE_SHEET, TEMPLATE_SHEET_EN) if name in book),
                             book.worksheets[0])
                if sheet.max_row and sheet.max_row > 100_000:
                    fail("单次 Excel 导入最多支持十万行")
                return table_rows(iter(sheet.values)), []
            finally:
                book.close()
        document = json.loads(raw.decode("utf-8-sig"), parse_float=Decimal)
        items = document["standardOperations"]
        if not isinstance(items, list):
            fail("JSON 的 standardOperations 必须是数组")
        categories = [
            CategoryInput(code=item["code"], name=item["displayName"], sort_order=item.get("sortOrder", 0))
            for item in document.get("categories", [])
        ]
        mapping = dict(zip(
            ("category", "operationCode", "operationName", "optionalNameZh",
             "finalStandardTimeSeconds", "remark", "status"), KEYS
        ))
        return [(i, {key: item.get(source) for source, key in mapping.items()} if isinstance(item, dict) else None)
                for i, item in enumerate(items, 1)], categories
    except HTTPException:
        raise
    except (ValueError, KeyError, AttributeError, OSError, TypeError, csv.Error) as error:
        fail(f"无法解析文件，请检查格式、表头或编码（{type(error).__name__}）")
    except Exception as error:
        fail(f"文件损坏或格式不受支持（{type(error).__name__}）")

def plan_import(db, filename, raw, update_existing):
    raw_rows, definitions = parse_file(filename, raw)
    declared = {item.code: item for item in definitions}
    categories = {category.code: category for category in db.scalars(select(Category))}
    operations = {op.code: op for op in db.scalars(select(Operation))}
    lines, changes, seen = [], [], set()
    counts = dict(add=0, update=0, skip=0, error=0)
    for line, data in raw_rows:
        if data is None:
            lines.append(dict(line=line, code="", category="", old=None, new=None, version=None,
                              action="error", message="该行须为 JSON 工序对象"))
            counts["error"] += 1
            continue
        code, category_code = string(data.get("code")), string(data.get("category"))
        op, category = operations.get(code), categories.get(category_code)
        action, message = "error", ""
        preview = dict(line=line, code=code, category=category_code, old=op.seconds if op else None,
                       version=op.version if op else None, new=None)
        try:
            if code in seen:
                action, message = "skip", "文件内工序编号重复，保留首条"
            elif op is not None and not update_existing:
                action, message = "skip", "编号已存在，默认跳过"
            else:
                definition = declared.get(category_code) or CategoryInput(code=category_code, name=category_code)
                active_text = string(data.get("active")).upper()
                if active_text not in {"", "TRUE", "FALSE", "ACTIVE", "INACTIVE", "启用", "停用", "1", "0"}:
                    raise ValueError("状态应为启用或停用")
                body = OperationInput(
                    category_id=category.id if category else 1, code=code, name=string(data.get("name")),
                    name_zh=string(data.get("name_zh")), seconds=string(data.get("seconds")),
                    remark=string(data.get("remark")), reason="批量导入确认",
                    active=active_text not in {"FALSE", "INACTIVE", "停用", "0"},
                )
                if category and not category.active and (not op or op.category_id != category.id):
                    raise ValueError("该分类已停用")
                action = "update" if op else "add"
                preview["new"] = body.seconds
                changes.append((op, category_code, definition, body))
        except ValidationError as error:
            names = {"seconds": "最终工时须为正数且最多三位小数", "code": "工序编号无效",
                     "name": "分类或工序名称无效", "name_zh": "中文名称过长", "remark": "备注过长"}
            message = "、".join(names.get(item["loc"][0], "字段无效") for item in error.errors())
        except ValueError as error:
            message = str(error)
        if code:
            seen.add(code)
        lines.append({**preview, "action": action, "message": message})
        counts[action] += 1
    fingerprint = sha256(raw)
    fingerprint.update(json.dumps([update_existing, lines], default=str, sort_keys=True).encode())
    return {"counts": counts, "lines": lines, "token": fingerprint.hexdigest()}, changes, categories

def upload_bytes(file):
    limit = 12 * 1024 * 1024
    raw = file.file.read(limit + 1)
    if len(raw) > limit:
        fail("文件大小不能超过 12 MB", 413)
    return raw

@router.post("/preview")
def preview(file: UploadFile, update_existing: bool = Form(False), db: Session = Depends(get_db)):
    return plan_import(db, file.filename, upload_bytes(file), update_existing)[0]

@router.post("/commit")
def commit_import(file: UploadFile, token: str = Form(...), update_existing: bool = Form(False),
                  db: Session = Depends(get_db), user=Depends(ST_USER)):
    result, changes, categories = plan_import(db, file.filename, upload_bytes(file), update_existing)
    if token != result["token"]:
        fail("文件或工时库已变化，请重新预览", 409)
    next_order = max((category.sort_order for category in categories.values()), default=0)
    for op, code, definition, body in changes:
        category = categories.get(code)
        if category is None:
            next_order += 1
            category = Category(code=code, name=definition.name, sort_order=definition.sort_order or next_order)
            db.add(category)
            db.flush()
            categories[code] = category
        body.category_id = category.id
        apply_operation(db, body, user.username, op)
    commit(db)
    return result

