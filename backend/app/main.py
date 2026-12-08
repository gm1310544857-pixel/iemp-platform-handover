import os

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm.exc import StaleDataError

from . import auth, balance_routes, catalog, configuration_plans, exports, fc_timestudy_routes, imports, packaging_plans, process_route_routes, projects
from .db import ROOT, make_engine

def create_app(engine=None, *, require_login=None):
    app = FastAPI(title="燃油箱标准工时管理系统", version="1.0")
    app.state.engine = engine if engine is not None else make_engine()
    app.state.require_login = (os.getenv("STANDARD_TIME_REQUIRE_LOGIN", "false").lower() == "true"
                               if require_login is None else require_login)

    @app.middleware("http")
    async def api_headers(request: Request, call_next):
        if request.url.path.startswith("/api/"):
            if request.method not in {"GET", "HEAD", "OPTIONS"} and request.headers.get("X-Standard-Time") != "1":
                return JSONResponse({"detail": "请求缺少系统标识"}, status_code=403)
            response = await call_next(request)
            response.headers["Cache-Control"] = "no-store"
            return response
        return await call_next(request)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request, error):
        labels = {
            "code": "编号", "name": "名称", "target_ct": "目标 CT",
            "seconds": "最终标准工时", "sort_order": "排序", "category_id": "分类",
            "username": "账号", "password": "密码",
            "current_password": "当前密码", "new_password": "新密码",
        }
        descriptions = {
            "missing": "为必填项", "greater_than": "须大于 0", "decimal_max_places": "最多保留三位小数",
            "decimal_parsing": "请输入有效数值", "finite_number": "须为有限数值",
            "decimal_max_digits": "数值超出范围", "decimal_whole_digits": "整数位数超出范围",
            "string_too_short": "不能为空", "string_too_long": "超出最大长度",
            "greater_than_equal": "数值低于允许范围",
        }
        detail = "；".join(
            f'{labels.get(item["loc"][-1], "输入")}{descriptions.get(item["type"], "格式不正确")}'
            for item in error.errors()
        )
        return JSONResponse({"detail": detail}, status_code=422)

    @app.exception_handler(StaleDataError)
    @app.exception_handler(IntegrityError)
    async def conflicting_write(request, error):
        return JSONResponse({"detail": "编号重复或数据已被其他会话修改，请刷新后重试"}, status_code=409)

    @app.get("/api/health")
    def health():
        return {"status": "ok"}

    for router in (auth.router, imports.router, exports.router, catalog.router, projects.router,
                   balance_routes.router, process_route_routes.router, packaging_plans.router, configuration_plans.router,
                   fc_timestudy_routes.router):
        app.include_router(router, prefix="/api")

    dist = ROOT / "frontend/dist"
    if (dist / "index.html").exists():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

        @app.get("/", include_in_schema=False)
        def index():
            return FileResponse(dist / "index.html", headers={"Cache-Control": "no-cache"})

    return app

app = create_app()

