from io import BytesIO
import re
from urllib.parse import unquote

from fastapi.testclient import TestClient
from openpyxl import load_workbook

from app.auth import put_user
from app.db import make_engine, migrate
from app.main import create_app
from app.seed import load_seed

HDR = {"X-Standard-Time": "1"}
HAN = re.compile(r"[\u4e00-\u9fff]")


def setup_client(tmp_path):
    engine = make_engine(f"sqlite:///{(tmp_path / 'en_export.db').as_posix()}")
    migrate(engine)
    load_seed(engine)
    put_user(engine, "admin", "abc123123", "ADMIN")
    app = create_app(engine, require_login=True)
    client = TestClient(app)
    assert client.post("/api/auth/login", headers=HDR, json={"username": "admin", "password": "abc123123"}).status_code == 200
    return client, engine


def test_english_exports_and_template_roundtrip(tmp_path):
    client, engine = setup_client(tmp_path)
    try:
        # 1. 英文模板下载 & 填写后可重新导入
        tpl = client.get("/api/operations/template?lang=en")
        assert tpl.status_code == 200
        assert "Standard_Time_Import_Template.xlsx" in unquote(tpl.headers["content-disposition"])
        wb = load_workbook(BytesIO(tpl.content))
        assert wb.sheetnames == ["Standard Time Library", "Instructions", "Available Categories"]
        sheet = wb["Standard Time Library"]
        headers = [cell.value for cell in sheet[1]]
        assert headers == ["Category", "Operation ID", "Operation Name", "Chinese Name", "Final Time(s)", "Comment", "Status"]
        assert not any(HAN.search(str(c.value or "")) for row in wb["Instructions"].iter_rows() for c in row)
        sheet.append(["PUMP", "EN-IMPORT-01", "English Roundtrip Op", "", 12.5, "from english template", "Active"])
        buf = BytesIO()
        wb.save(buf)
        preview = client.post(
            "/api/operations/import/preview",
            headers=HDR,
            files={"file": ("Standard_Time_Import_Template.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        assert preview.status_code == 200
        assert preview.json()["counts"]["add"] == 1

        # 2. 英文工时库导出 (xlsx + csv)
        exp_csv = client.get("/api/operations/export?format=csv&lang=en")
        assert exp_csv.status_code == 200
        assert "Standard_Time_Library.csv" in unquote(exp_csv.headers["content-disposition"])
        first_line = exp_csv.content.decode("utf-8-sig").splitlines()[0]
        assert "Category,Operation ID,Operation Name,Chinese Name,Final Time(s),Comment,Status" == first_line
        assert ",Active" in exp_csv.content.decode("utf-8-sig")

        exp_xlsx = client.get("/api/operations/export?format=xlsx&lang=en")
        assert exp_xlsx.status_code == 200
        wb_ops = load_workbook(BytesIO(exp_xlsx.content))
        assert wb_ops.sheetnames == ["Standard Time Library"]

        # 3. 英文项目汇总报告导出
        projects = client.get("/api/projects").json()
        pid = projects[0]["id"]
        proj_exp = client.get(f"/api/projects/{pid}/export?lang=en")
        assert proj_exp.status_code == 200
        assert "-Standard-Time-Report.xlsx" in unquote(proj_exp.headers["content-disposition"])
        wb_proj = load_workbook(BytesIO(proj_exp.content))
        assert "Project Summary" in wb_proj.sheetnames
        assert "Operation Assignments" in wb_proj.sheetnames
        assert "Station CT" in wb_proj.sheetnames
        for name in wb_proj.sheetnames:
            assert not HAN.search(name), f"Chinese sheet name: {name}"
            ws = wb_proj[name]
            for cell in ws[1]:
                assert not HAN.search(str(cell.value or "")), f"Chinese header in {name}: {cell.value}"
        summary_values = [str(row[0].value or "") + " | " + str(row[1].value or "") for row in wb_proj["Project Summary"].iter_rows(min_row=2)]
        for line in summary_values:
            assert not HAN.search(line), f"Chinese cell in Project Summary: {line}"

        # 4. 英文工艺配置节拍报告导出
        ct_exp = client.get(f"/api/projects/{pid}/cycle-time/export?lang=en")
        assert ct_exp.status_code == 200
        assert "-Process-Configuration-" in unquote(ct_exp.headers["content-disposition"])
    finally:
        engine.dispose()
