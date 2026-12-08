# 工业化工程管理平台（IEMP）完整交接工程

> **Industrial Engineering Management Platform (IEMP)** — 源代码、数据资产、算法原理、部署配置与技术交接一体化仓库。

本仓库是工业化工程管理平台的完整交接包，整合了已部署在同一 Web 站点下的全部功能模块、前后端源代码、参考数据、脱敏业务数据库快照、部署脚本以及面向研发与工业工程（IE）人员的深度技术交接文档。

---

## 一、平台核心功能模块

| 模块 | 访问路径 | 当前状态 | 核心能力摘要 |
| --- | --- | --- | --- |
| **平台首页与使用说明** | `/`、`/?module=guide` | 已上线 | 四大模块统一入口、全局中英文切换（`EN/ZH`）、全模块图文使用手册与截图放大预览、**账号管理与按模块权限控制**（管理员可新增用户/分配模块/查看或重置密码，普通用户个人数据严格隔离） |
| **标准工时与产线优化** | `/#home` | 已上线 | 标准工时库与分类管理、项目工艺配置（快照隔离与多版本）、Decimal 精确节拍引擎、工艺路线编辑器、OR-Tools CP-SAT 统一周期排程与线平衡优化、配置方案复用、中英文 Excel 模板与对比报告导出（另含 FC 精加工 Time Study 独立模块源码 `fc_timestudy_*`） |
| **包装方案设计** | `/?module=packaging` | 已上线 | 壳体纸箱、总成纸箱、围板箱、料架四大包装设计引擎 + 托盘装载计算 + Three.js 三维装箱预览（支持单图吹塑建模与三视图三维重建）+ 按账号隔离的方案版本管理 + 中英文 Word/CSV/SVG 报告导出 |
| **工业化培训** | `/?module=training` | 入口已预留 | 独立路由、顶栏导航、首页卡片与双语占位页面已建好，待后续接入具体业务 |
| **报价** | `/?module=quotation` | 入口已预留 | 独立路由、顶栏导航、首页卡片与双语占位页面已建好，待后续接入具体业务 |

---

## 二、交接文档导航（建议按顺序阅读）

所有交接文档均位于 [`docs/handover/`](./docs/handover/) 目录，所有算法公式与约束规则均直接对照当前生产源码逐行核实：

1. **[00-项目总览与架构交接.md](./docs/handover/00-项目总览与架构交接.md)**
   - 整体系统架构图、Monorepo 双前端设计原因、iframe 多语言通信协议、认证权限与 CSRF/乐观锁安全机制、待扩展模块接入指南。
2. **[01-标准工时与节拍计算引擎详解.md](./docs/handover/01-标准工时与节拍计算引擎详解.md)**
   - 工时库与项目快照隔离机制、配置方案管理、**`cycle.py` 精确节拍与走动/平衡率数学公式**、批量导入与 `Cycle_Time_Calculation.xlsx` 动态模板导出原理。
3. **[02-工艺路线与线平衡优化算法详解.md](./docs/handover/02-工艺路线与线平衡优化算法详解.md)**
   - 固定链/互斥分支/条件工序/自由工序/停用旁路引擎、**OR-Tools CP-SAT 周期排程与 4 大优化目标数学模型**（含跨站走动哈密顿回路、跨周期回绕校验、RPW 热启动）、旧版 V2.2 优化器共存机制。
4. **[03-包装方案设计模块与三维装箱算法详解.md](./docs/handover/03-包装方案设计模块与三维装箱算法详解.md)**
   - 壳体纸箱、总成纸箱、围板箱、料架、托盘装载五大计算引擎的**全部参数与精确公式**、Three.js 三维预览与图片/三视图重建管线、Word `.docx` 模板自动生成与 Canvas 工程图原理。
5. **[04-数据资产、数据库结构与运维部署清单.md](./docs/handover/04-数据资产、数据库结构与运维部署清单.md)**
   - 全部 19 张数据库表结构与 ER 关系图、Alembic 迁移历史（`0001`–`0010`，含多用户权限与数据隔离）、仓库内参考数据与脱敏库用法、全量自动化测试命令、Render+Neon / Docker / Windows Server 离线部署运维指南。
6. **[IEMP-Windows-Server-部署与操作手册.md](./deployment/windows/IEMP-Windows-Server-%E9%83%A8%E7%BD%B2%E4%B8%8E%E6%93%8D%E4%BD%9C%E6%89%8B%E5%86%8C.md)**
   - Windows Server x64 离线一键安装、账号管理与权限隔离、日常备份升级与故障排查完整手册。

---

## 三、目录结构总览

```text
iemp-platform-handover/
├── backend/                     # FastAPI 统一后端（Python 3.12 + SQLAlchemy + Alembic + OR-Tools）
│   ├── app/                     # 业务路由、账号权限与隔离、节拍引擎、CP-SAT 求解器、工艺路线、中英文 Excel 导出、包装持久化 API、FC 精加工 Time Study
│   ├── migrations/              # Alembic 数据库迁移脚本（0001 ~ 0010）
│   ├── tests/                   # 后端自动化测试套件（pytest 用例，含多用户管理与英文导出测试）
│   ├── requirements.txt         # 生产运行依赖
│   └── requirements-dev.txt     # 开发与测试依赖
├── frontend/                    # 平台主前端与标准工时前端（React 19 + Vite 6 + Tailwind 4 + ECharts）
│   ├── src/                     # 平台壳、账号管理后台、标准工时、工艺路线、线平衡看板、FC Time Study、中英文与使用说明
│   ├── scripts/                 # build-packaging.mjs（联动打包 packaging-frontend 至 public/assets/packaging）
│   └── tests/                   # Playwright 浏览器端到端验收测试（含多用户权限与数据隔离 E2E）
├── packaging-frontend/          # 包装方案设计独立前端（React 18 + Three.js + R3F v8 + Vite 5 + Vitest）
│   ├── src/modules/             # shell / assembly / board-box / rack / pallet / presentation 六大核心模块
│   ├── src/exports/             # 中英文 Word .docx 模板导出与三视图 Canvas 渲染
│   ├── src/plans/               # 按账号隔离的方案版本管理与后端 API 对接
│   └── e2e/                     # 包装模块端到端测试（另含 Vitest 单元测试）
├── deployment/                  # Windows Server x64 离线安装包构建脚本（WinSW + NSIS + 嵌入式 Python + 预置种子库 + 部署操作手册）
├── docs/
│   ├── handover/                # ★ 本次编写的完整交接技术与算法文档（00 ~ 04）
│   └── design-plans/            # 历史迭代设计方案文档留档
├── reference/                   # 业务数据资产与参考工程规范
│   ├── standard_time_v1_seed.json                   # 标准工时与 GLY K011 PHEV 初始种子数据
│   ├── Fuel_Tank_Standard_Time_Data-GLY K011 PHEV.xlsx  # 原始标准工时 Excel 样本
│   ├── sample-database/standard_time.handover.db    # 已脱敏（清空 users/login_sessions）的完整业务演示数据库
│   ├── business-docs/                               # 原始业务需求与开发指令留档
│   └── packaging-specs/                             # 纸箱与围板箱参考规格书（PPTX/DOC）及结构示意图
├── Dockerfile                   # 三阶段容器镜像（自动构建 packaging-frontend → frontend → backend）
├── compose.yaml                 # Docker Compose + PostgreSQL 16 本地/生产编排
├── package.json                 # 根目录统一开发、构建与测试脚本入口
└── .env.example                 # 环境变量配置示例
```

---

## 四、5 分钟本地快速启动（Windows PowerShell）

环境要求：**Python 3.12**、**Node.js 22 LTS**、**npm**。

```powershell
# 1. 安装后端 Python 依赖
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements-dev.txt

# 2. 一键安装两个前端依赖（frontend 与 packaging-frontend 独立隔离）
npm run install:all

# 3. 一键构建完整平台（先构建包装前端至 frontend/public/assets/packaging，再构建主前端）
npm run build:platform

# 4. 初始化数据库并启动后端服务（默认免登录模式，SQLite 写入 data/standard_time.db）
Push-Location backend
..\.venv\Scripts\python.exe -m app.cli init
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
Pop-Location
```

启动后访问 `http://127.0.0.1:8000` 即可使用全部模块。

### 使用带完整业务演示数据的脱敏数据库（可选）
如果你想直接查看包含已有优化历史、配置方案与已保存包装方案的完整演示库，在步骤 4 前执行：
```powershell
New-Item -ItemType Directory -Path data -Force | Out-Null
Copy-Item reference/sample-database/standard_time.handover.db data/standard_time.db
```
再运行 `app.cli init --without-seed` 即可（数据库已清除全部账号与登录会话，开启账号模式时通过 `app.cli user admin --role ADMIN` 创建新管理员）。

---

## 五、常用开发与验证命令

```powershell
# 根目录快捷命令
npm run dev:frontend        # 启动主前端开发服 (127.0.0.1:5173，自动代理 /api -> 8000)
npm run dev:packaging       # 独立启动包装前端开发服
npm run build:platform      # 全平台生产构建（更新包装代码后务必执行此命令同步至同站点）
npm run test:packaging      # 运行包装模块全部 Vitest 单元测试（256 项）
npm run test:e2e            # 运行平台 Playwright E2E 测试（需先执行 build:platform）

# 后端全量测试
.\.venv\Scripts\python.exe -m pytest backend -q
```
