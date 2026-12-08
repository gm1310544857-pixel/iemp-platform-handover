import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from hashlib import sha256
import json
from threading import BoundedSemaphore
from time import monotonic
from uuid import uuid4

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .auth import get_db, require_module, require_project_access
from .balance import INPUT_ERRORS, BalanceProblem, issue, solve
from .balance_layout import evaluate_board, expand_stations, layout_info, optimize_bottleneck, problem_for, solve_layout, station_counts, valid_relocations
from .balance_schema import (COMBINED_PERIODIC_MODES, BoardInput, ConfirmInput, DraftInput, LayoutInput, LayoutSearch, PeriodicStart,
                             PolicyInput, RestoreInput, RevisionInput, RunDeleteInput,
                             STAFF_TARGET_MODES, STATION_TARGET_MODES, SavedBalancePolicy, SolveSettings, StartInput, TemplateInput)
from .balance_templates import optimization_snapshot, publication_policy, source_constraints, template_suggestions, validate_template
from .common import commit, fail, fields, get_or_404
from .cycle import MODEL_VERSION, calculate, with_current_walking_estimate, with_station_balance
from .models import BalanceTemplate, Category, OptimizationDraft, OptimizationRun, Project, ProjectVersion, timestamp
from .periodic_balance import PeriodicProblem, milliseconds, refresh_periodic_result
from .periodic_board import (board_machine_points, board_operations, board_station_groups, board_trial_problem,
                             evaluate_periodic_board, reopenable_board_points)
from .projects import details, exact_json, record_version, saved_configuration, stored_version, with_legacy_types, write_graph
from .station_numbering import numbered_candidate, numbered_configuration, numbered_result

ST_USER = require_module("standard-time")
router = APIRouter(prefix="/projects/{key}/balance", dependencies=[Depends(require_project_access)])
logger = logging.getLogger(__name__)
workers = ThreadPoolExecutor(max_workers=2, thread_name_prefix="line-balance")
slots = BoundedSemaphore(2)
RUN_FIELDS = "id source_revision source_hash status modifier started_at completed_at settings"
DRAFT_FIELDS = "id run_id candidate_id name modifier timestamp applied_revision"
PERIODIC_ENGINE_VERSION = 7
PERIODIC_TIME_LIMIT_SECONDS = 5
COMBINED_PERIODIC_TIME_LIMIT_SECONDS = 30


def fingerprint(snapshot):
    return sha256(json.dumps(snapshot, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()


def from_snapshot(snapshot, policy=None, *, board_preview=False):
    saved = SavedBalancePolicy.model_validate(snapshot.get("balance", {}))
    return BalanceProblem(snapshot, saved if policy is None else policy,
                          generated_predecessors=saved.generated_predecessors, project_predecessors=saved.project_predecessors,
                          board_preview=board_preview)


def writeable(db, key, revision):
    project = get_or_404(db, Project, key, "项目")
    if project.archived or project.revision != revision:
        fail("项目已归档或已有更新，请刷新后重试", 409)
    return project


def view(db, project):
    problem = from_snapshot(saved_configuration(db, project))
    policy = problem.policy.model_copy(update={"operations": problem.base_constraints})
    baseline = problem.baseline
    saved = stored_version(db, project).result
    if not saved.get("message") and saved.get("ct") is not None:
        baseline["model_note"] = saved.get("model_note") or baseline["model_note"]
    return exact_json(dict(revision=project.revision, policy=policy, baseline=baseline, issues=problem.issues,
                           eligibility=problem.eligibility, staff_ready=problem.staff_ready, homes=problem.homes))


@router.get("")
def get_balance(key: int, db: Session = Depends(get_db)):
    return view(db, get_or_404(db, Project, key, "项目"))


@router.put("/policy")
def save_policy(key: int, body: PolicyInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project = writeable(db, key, body.revision)
    snapshot = saved_configuration(db, project)
    _, defaults = source_constraints(snapshot)
    policy = body.policy.model_copy(update={"operations": {
        key: rule.model_copy(update={"confirmed": True})
        for key, rule in body.policy.operations.items() if rule != defaults.get(key)
    }})
    problem = from_snapshot(snapshot, policy)
    if problem.structural:
        fail({"message": "；".join(item["message"] for item in problem.structural), "issues": problem.structural})
    # A policy edit records verified facts separately from the existing execution schedule.
    previous_result = stored_version(db, project).result
    project.revision += 1
    db.flush()
    balance = policy.model_dump(mode="json")
    for field in ("generated_predecessors", "project_predecessors"):
        if edges := getattr(problem, field):
            balance[field] = edges
    record_version(db, project, previous_result, user.username, balance=balance)
    commit(db)
    return view(db, project)


@router.get("/quick")
def get_quick(key: int, db: Session = Depends(get_db)):
    project = get_or_404(db, Project, key, "项目")
    snapshot = optimization_snapshot(db, saved_configuration(db, project), one_click=True)
    problem = from_snapshot(snapshot)
    return exact_json(dict(revision=project.revision, issues=problem.issues,
                           pending_count=len(problem.pending_ids), inherited_count=len(snapshot["quick"]["inherited"]),
                           movable_count=sum(item["movable"] for item in problem.eligibility.values()),
                           eligibility=problem.eligibility, templates=snapshot["quick"]["templates"],
                           inherited=snapshot["quick"]["inherited"], operations=problem.constraints, staff_ready=problem.staff_ready))


@router.get("/templates")
def get_templates(key: int, db: Session = Depends(get_db)):
    return template_suggestions(db, saved_configuration(db, get_or_404(db, Project, key, "项目")))


@router.put("/templates/{category_id}")
def put_template(key: int, category_id: int, body: TemplateInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project = get_or_404(db, Project, key, "项目")
    if project.archived:
        fail("项目已归档", 409)
    category = db.get(Category, category_id, with_for_update=True)
    if category is None:
        fail("工艺类别不存在", 404)
    snapshot = saved_configuration(db, project)
    if not any(row["category"] == category.code for row in snapshot["assignments"]):
        fail("当前项目没有此类别的工序")
    current = db.get(BalanceTemplate, category_id)
    if body.revision != (current.revision if current else 0):
        fail("模板已被更新，请刷新后再保存", 409)
    validate_template(db, category, body.rules)
    rules = {str(key): rule.model_dump(mode="json") for key, rule in body.rules.items()}
    if current:
        current.rules = rules
        current.modifier = user.username
        current.revision += 1
    else:
        current = BalanceTemplate(category_id=category_id, rules=rules, modifier=user.username)
        db.add(current)
    commit(db)
    return {"revision": current.revision}


def run_summary(run):
    settings = run.settings.get("solver", run.settings)
    if "periodic_mode" in run.settings:
        settings = {**settings, "periodic_mode": run.settings["periodic_mode"]}
        for field in ("target_stations", "target_staff", "max_labor_balance_pct"):
            if run.settings.get(field) is not None:
                settings[field] = run.settings[field]
    return {**fields(run, RUN_FIELDS), "mode": run.settings.get("v22_mode", "QUICK" if "quick" in run.snapshot else "ADVANCED"),
            "settings": settings,
            "requires_review": any(candidate["validation_status"] == "PENDING"
                                   for candidate in (run.output or {}).get("candidates", []))}


def labor_balance_limit_bps(settings):
    return int(Decimal(settings.get("max_labor_balance_pct", "100")) * 100)


def periodic_output(snapshot, settings, cancelled):
    from .periodic_solver import solve_periodic

    plan = PeriodicProblem(snapshot)
    baseline = settings["baseline"]
    mode = settings["periodic_mode"]
    time_limit = (COMBINED_PERIODIC_TIME_LIMIT_SECONDS if mode in COMBINED_PERIODIC_MODES
                  else PERIODIC_TIME_LIMIT_SECONDS)
    target_stations = settings.get("target_stations")
    target_staff = settings.get("target_staff")
    target = Decimal(settings["solver"]["target_ct"] or snapshot["target_ct"])
    issues = list(plan.issues)
    if plan.has_errors():
        return dict(status="BLOCKED", baseline=baseline, candidates=[], issues=issues)
    focus = []
    if mode == "BOTTLENECK":
        critical = set(baseline["bottleneck_stations"])
        critical.update(row["code"] for row in baseline["stations"] if row["ct"] and Decimal(row["ct"]) > target)
        focus = ([point for key, group in plan.groups.items() if key in critical for point in group]
                 if baseline.get("periodic_validated") else [point for point in plan.points if point in critical])
        shared = set(baseline.get("shared_resources", []))
        focus.extend(row["station"] for row in plan.plan.rows.values() if row["resource"] in shared)
    output = solve_periodic(**plan.inputs(), current_groups=plan.groups, target=milliseconds(target), mode=mode, time_limit=time_limit,
                            focus=list(dict.fromkeys(focus)), cancelled=cancelled, target_stations=target_stations,
                            target_staff=target_staff, max_labor_balance_bps=labor_balance_limit_bps(settings))
    candidates = []
    for solution in output["solutions"]:
        if mode == "BOTTLENECK" and baseline["ct"] is not None and solution["ct"] >= milliseconds(baseline["ct"]):
            continue
        candidates.append(plan.candidate(solution, target, len(candidates) + 1))
    status = output["status"]
    if status == "CANCELLED":
        candidates = []
    status_map = {"OPTIMAL": "NO_IMPROVEMENT", "FEASIBLE": "NO_IMPROVEMENT", "INVALID": "BLOCKED"}
    for message in output.get("diagnostics", ()):
        issues.append(issue("PERIODIC_SOLVER", str(message), severity="WARNING"))
    if not candidates and status in {"INFEASIBLE", "TIME_LIMIT"}:
        limit = settings.get("max_labor_balance_pct")
        conditions = "目标 CT" + (f"和人工线平衡率上限 {limit}%" if limit is not None else "")
        message = (f"已到搜索时限，尚未找到满足{conditions}的候选。" if status == "TIME_LIMIT" else
                   f"在已登记的工艺、设备和人员约束下，未找到满足{conditions}的周期排程。")
        counts = [f"{value} {unit}" for value, unit in ((target_stations, "站"), (target_staff, "人")) if value is not None]
        if counts:
            message = f"目标 {'、'.join(counts)}。{message}"
        issues.append(issue(status, message, severity="WARNING"))
    solver_info = dict(type="cp_sat_periodic", status=status,
                       globally_optimal=bool(candidates and all(item["proof"] == "OPTIMAL" for item in candidates)),
                       elapsed_ms=output.get("elapsed_ms"), time_limit_seconds=time_limit, stages=output.get("stages", []),
                       stop="LIMIT" if status == "TIME_LIMIT" or any(
                           stage in {"UNKNOWN", "FEASIBLE"} for stage in output.get("stages", ())) else None)
    return dict(status="COMPLETED" if candidates else status_map.get(status, status), baseline=baseline,
                candidates=candidates, issues=issues, solver_info=solver_info)


def run_worker(engine, run_id, snapshot, settings):
    next_poll = 0

    def cancelled():
        nonlocal next_poll
        now = monotonic()
        if now < next_poll:
            return False
        next_poll = now + .10
        with Session(engine) as db:
            return db.scalar(select(OptimizationRun.status).where(OptimizationRun.id == run_id)) != "RUNNING"

    try:
        try:
            mode = settings.get("v22_mode") if isinstance(settings, dict) else None
            if mode == "PERIODIC":
                output = periodic_output(snapshot, settings, cancelled)
            elif mode == "STATIONS":
                output = solve_layout(snapshot, LayoutSearch.model_validate(settings["layout_search"]), cancelled=cancelled)
            else:
                problem = from_snapshot(snapshot)
                effective = SolveSettings.model_validate(settings["solver"]) if mode else settings
                focus = bottleneck_stations(problem) if mode == "BOTTLENECK" else ()
                output = optimize_bottleneck(problem, effective, focus, cancelled) if mode == "BOTTLENECK" else (
                    solve(problem, effective, cancelled=cancelled))
                if focus:
                    output["bottlenecks"] = bottleneck_report(problem)
                    for entry in output["candidates"]:
                        for item in entry["diffs"]:
                            if item["from_station"] in focus:
                                item["reason"] = f'缓解 {item["from_station"]} 的已识别瓶颈负荷'

            if "quick" in snapshot:
                output["pending_count"] = len(from_snapshot(snapshot).pending_ids)
        except Exception:
            logger.exception("Optimization failed (%s)", run_id)
            output = {"status": "FAILED", "candidates": [],
                      "issues": [issue("SOLVER_FAILED", "计算异常，请查看服务日志后重试")]}
        with Session(engine) as db, db.begin():
            updated = db.execute(update(OptimizationRun)
                                 .where(OptimizationRun.id == run_id, OptimizationRun.status == "RUNNING")
                                 .values(status=output["status"], output=exact_json(output), completed_at=timestamp()))
            if updated.rowcount == 1 and "quick" in snapshot and output["status"] == "COMPLETED":
                run = db.get(OptimizationRun, run_id)
                labels = {"MIN_CHANGE": "最小改动", "MAX_BALANCE": "平衡率优先", "MIN_STAFF": "人员精简"}
                for candidate in output["candidates"]:
                    title = candidate.get("label") or " / ".join(labels[strategy] for strategy in candidate["strategies"])
                    db.add(OptimizationDraft(run_id=run_id, candidate_id=candidate["id"],
                                             name=f"V{run.source_revision} · {title}", modifier=run.modifier))
    finally:
        slots.release()


def expire_runs(db, key):
    cutoff = (datetime.now(timezone.utc) - timedelta(seconds=60)).isoformat(timespec="milliseconds")
    stale = db.scalar(select(OptimizationRun.id).where(OptimizationRun.project_id == key,
                      OptimizationRun.status == "RUNNING", OptimizationRun.started_at < cutoff).limit(1))
    if stale:
        db.execute(update(OptimizationRun).where(OptimizationRun.project_id == key,
                   OptimizationRun.status == "RUNNING", OptimizationRun.started_at < cutoff)
                   .values(status="FAILED", completed_at=timestamp(),
                           output={"status": "FAILED", "candidates": [], "issues": [
                               issue("INTERRUPTED", "计算进程中断或超时，请重新运行")]}))
        commit(db)


def get_run(db, key, run_id):
    run = db.get(OptimizationRun, run_id)
    if run is None or run.project_id != key:
        fail("优化记录不存在", 404)
    return run


def enqueue_run(db, project, snapshot, settings, source_hash, user):
    if not slots.acquire(blocking=False):
        fail("求解服务正在处理其他任务，请稍后重试", 429)
    try:
        run = OptimizationRun(id=uuid4().hex, project_id=project.id, source_revision=project.revision, status="RUNNING",
                              snapshot=snapshot, source_hash=source_hash,
                              settings=settings if isinstance(settings, dict) else settings.model_dump(mode="json"), modifier=user.username)
        db.add(run)
        commit(db)
        workers.submit(run_worker, db.get_bind(), run.id, snapshot, settings)
    except BaseException:
        slots.release()
        raise
    return run_summary(run)


@router.post("/runs", status_code=202)
def start_run(key: int, body: StartInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project = writeable(db, key, body.revision)
    source = saved_configuration(db, project)
    snapshot = optimization_snapshot(db, source)
    return enqueue_run(db, project, snapshot, body.settings, fingerprint(source), user)


@router.post("/one-click", status_code=202)
def one_click(key: int, body: RevisionInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project = writeable(db, key, body.revision)
    source = saved_configuration(db, project)
    snapshot = optimization_snapshot(db, source, one_click=True)
    settings = SolveSettings(strategy="MAX_BALANCE", allow_reassign=True, allow_groups=True)
    return enqueue_run(db, project, snapshot, settings, fingerprint(source), user)


def periodic_baseline(db, project, problem):
    saved = stored_version(db, project).result
    fallback = with_current_walking_estimate(saved, problem.snapshot)
    result = (saved if saved.get("periodic_validated") and saved.get("model_version") == MODEL_VERSION else
              refresh_periodic_result(problem.snapshot, fallback))
    return {**with_station_balance(result, problem.snapshot), "station_count": len(problem.groups)}


@router.get("/periodic")
def get_periodic(key: int, db: Session = Depends(get_db)):
    project = get_or_404(db, Project, key, "项目")
    problem = PeriodicProblem(optimization_snapshot(db, saved_configuration(db, project)))
    return exact_json(dict(revision=project.revision, physical_points=problem.points, **problem.config,
                           issues=problem.issues, baseline=periodic_baseline(db, project, problem),
                           predecessors={item["id"]: item["predecessors"] for item in problem.operations}))


@router.post("/periodic/runs", status_code=202)
def start_periodic(key: int, body: PeriodicStart, db: Session = Depends(get_db), user=Depends(ST_USER)):
    from .periodic_solver import current_staff_count

    project = writeable(db, key, body.revision)
    source = saved_configuration(db, project)
    snapshot = optimization_snapshot(db, source)
    plan = PeriodicProblem(snapshot)
    if body.target_stations is not None and (body.mode not in STATION_TARGET_MODES or body.target_stations > len(plan.groups)):
        fail("目标工作站数须在 1 和当前工作站数之间，适用于最少工作站和综合优化。")
    if body.target_staff is not None:
        staff = current_staff_count(plan.operations, plan.kinds)
        if body.mode not in STAFF_TARGET_MODES or not min(1, staff) <= body.target_staff <= staff:
            fail("目标人员数量须在当前工艺可用范围内，适用于最少人员和综合优化。")
    settings = dict(v22_mode="PERIODIC", periodic_mode=body.mode, periodic_engine_version=PERIODIC_ENGINE_VERSION,
                    solver=SolveSettings(target_ct=body.target_ct).model_dump(mode="json"),
                    target_stations=body.target_stations, target_staff=body.target_staff,
                    max_labor_balance_pct=format(body.max_labor_balance_pct, "f"),
                    baseline=exact_json(periodic_baseline(db, project, plan)))
    return enqueue_run(db, project, snapshot, settings, fingerprint(source), user)


def analysis_result(problem):
    result, _, errors = problem.evaluate(problem.original, problem.target)
    if not errors and result:
        return result
    return calculate(problem.stations, problem.kinds, list(problem.rows.values()), problem.target,
                     serial_stations=problem.stations)


def bottleneck_stations(problem, baseline=None):
    baseline = baseline or analysis_result(problem)
    critical = {code for code in baseline["bottleneck_stations"]}
    for resource in baseline.get("shared_resources", []):
        critical.update(row["station"] for row in problem.rows.values() if row["resource"] == resource)
    return sorted(critical)


def bottleneck_report(problem):
    analysis = analysis_result(problem)
    all_loads = {r["code"]: r["workload"] for r in [*analysis["operators"], *analysis["machines"]]}
    line = analysis["ct"]
    rows = []
    for station in analysis["stations"]:
        work = [row for row in problem.rows.values() if row["station"] == station["code"]]
        loads = {"OPERATOR": Decimal(0), "MACHINE": Decimal(0)}
        per_resource = {}
        for row in work:
            segments = [(p["resource"], Decimal(p["seconds"])) for p in row.get("phases", [])]
            for resource, time in segments or [(row["resource"], row["seconds"])]:
                kind = problem.kinds.get(resource)
                if kind in loads:
                    loads[kind] += time
                    per_resource[resource] = per_resource.get(resource, 0) + time
        rows.append(dict(**station, human=loads["OPERATOR"], machine=loads["MACHINE"], resources=per_resource,
                         flow_wait=bool(station["ct"] and station["ct"] > max(per_resource.values(), default=0)),
                         precedence_count=sum(bool(row.get("predecessors")) for row in work),
                         critical_resources=sorted(code for code in per_resource if all_loads.get(code) == line)))
    return dict(stations=rows, target_delta=analysis["target_delta"], critical_stations=bottleneck_stations(problem, analysis))


@router.get("/workbench")
def get_workbench(key: int, periodic: bool = False, db: Session = Depends(get_db)):
    project = get_or_404(db, Project, key, "项目")
    source = saved_configuration(db, project)
    if periodic:
        plan = PeriodicProblem(optimization_snapshot(db, source), manual_resources=True)
        rows = plan.plan.rows
        options = {
            op["id"]: ([{"station": rows[op["id"]]["station"], "resource": rows[op["id"]]["resource"]}]
                       if rows[op["id"]].get("phases") else
                       [dict(station=point, resource=code) for point, choices in op["options"].items() for code in choices[0]])
            for op in plan.operations
        }
        return exact_json(dict(revision=project.revision, layout=layout_info(source), kinds=plan.kinds,
                               station_groups=plan.groups, machine_points=sorted({point for code, point in plan.plan.homes.items()
                                                                               if plan.kinds[code] == "MACHINE"}),
                               reopenable_points=reopenable_board_points(plan),
                               bottlenecks=bottleneck_report(plan.plan), options=options, groups=plan.plan.groups,
                               issues=plan.issues, eligibility=plan.plan.eligibility, pending=[],
                               locked=[key for key in rows if plan.plan.immovable(key)]))
    plan = from_snapshot(optimization_snapshot(db, source, one_click=True))
    board = from_snapshot(plan.config, board_preview=True)
    return exact_json(dict(revision=project.revision, layout=layout_info(source), kinds=plan.kinds, bottlenecks=bottleneck_report(plan),
                           options={key: [{"station": station, "resource": resource} for station, resource in pairs]
                                    for key, pairs in board.options.items()},
                           groups=board.groups, issues=board.issues, eligibility=board.eligibility, pending=sorted(board.pending_ids),
                           locked=[key for key in board.ids if board.immovable(key)]))


@router.put("/layout")
def save_layout(key: int, body: LayoutInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project = writeable(db, key, body.revision)
    source = saved_configuration(db, project)
    plan = from_snapshot(source)
    layout = layout_info(source)
    for code, item in body.stations.items():
        if item.active != (code in source["stations"]):
            fail("启用或停用工作站须通过工作站方案应用")
        if code not in source["stations"] and (not item.name.strip() or not item.physical_location.strip()):
            fail(f"备用工位 {code} 须填写名称及物理位置")
        if any(plan.kinds.get(resource) != kind for kind, codes in (("OPERATOR", item.operators), ("MACHINE", item.machines))
               for resource in codes):
            fail(f"工位 {code} 的人员或设备编号不属于项目资源")
        layout[code] = item.model_dump(mode="json")
    rows = [{**row, "seconds": Decimal(row["seconds"])} for row in source["assignments"]]
    if body.phases is not None:
        if set(body.phases) - plan.rows.keys():
            fail("存在未知工序")
        for row in rows:
            if row["id"] not in body.phases:
                continue
            phases = body.phases[row["id"]]
            rule = plan.constraints[row["id"]]
            if phases and (len({plan.kinds.get(p.resource) for p in phases}) != 2
                    or any(not (binding := plan.policy.resources.get(p.resource)) or binding.station != row["station"]
                           or (not plan.operator_qualified(row["id"], binding) if plan.kinds.get(p.resource) == "OPERATOR"
                               else not rule.capabilities or not set(rule.capabilities).issubset(binding.capabilities))
                           for p in phases)):
                fail(f'{row["code"]} 的阶段需要已确认的同站人员资质和设备能力')
            row["phases"] = [p.model_dump(mode="json") for p in phases]
    touched = {row["station"] for row in rows if row.get("phases")}
    serial = set(source.get("serial_stations", [])) | touched
    result = calculate(source["stations"], plan.kinds, rows, project.target_ct,
                       serial_stations=serial if serial or "serial_stations" in source else None)
    if result["errors"]:
        fail("；".join(message for errors in result["errors"].values() for message in errors))
    project.revision += 1
    db.flush()
    write_graph(db, project, source["stations"], source["resources"], rows, user.username, result,
                replace=True, balance=source.get("balance"), station_layout=layout)
    commit(db)
    return exact_json(details(db, project))


@router.post("/bottleneck", status_code=202)
def start_bottleneck(key: int, body: RevisionInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project = writeable(db, key, body.revision)
    source = saved_configuration(db, project)
    settings = SolveSettings(strategy="MAX_BALANCE", allow_reassign=True, allow_groups=True)
    return enqueue_run(db, project, optimization_snapshot(db, source, one_click=True),
                       {"v22_mode": "BOTTLENECK", "solver": settings.model_dump(mode="json")}, fingerprint(source), user)


@router.post("/station-search", status_code=202)
def start_station_search(key: int, body: LayoutSearch, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project = writeable(db, key, body.revision)
    source = saved_configuration(db, project)
    if (body.mode == "EXACT" and body.count is None
            or body.minimum is not None and body.maximum is not None and body.minimum > body.maximum):
        fail("请填写有效的目标工作站数量或搜索范围")
    if body.objective == "BALANCE" and body.mode == "EXACT" and body.count != len(source["stations"]):
        fail("平衡率优先模式须保持当前工作站数量")
    if body.close and body.close not in source["stations"]:
        fail("要合并的工作站不在当前已启用方案中")
    settings = {"v22_mode": "STATIONS", "layout_search": body.model_dump(mode="json"),
                "solver": SolveSettings(strategy="MAX_BALANCE").model_dump(mode="json")}
    return enqueue_run(db, project, optimization_snapshot(db, source, one_click=True),
                       settings, fingerprint(source), user)


@router.post("/board/preview")
@router.post("/board/draft", status_code=201)
def board(key: int, body: BoardInput, request: Request, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project = writeable(db, key, body.revision)
    source = saved_configuration(db, project)
    snapshot = optimization_snapshot(db, source, one_click=not body.periodic)
    if body.periodic:
        plan = PeriodicProblem(snapshot, manual_resources=True)
        baseline = periodic_baseline(db, project, plan)
        entry, errors = evaluate_periodic_board(plan, body)
        settings = dict(v22_mode="PERIODIC", periodic_mode="VALIDATE", periodic_engine_version=PERIODIC_ENGINE_VERSION,
                        solver=SolveSettings().model_dump(mode="json"), closed_stations=body.closed_stations,
                        added_stations=body.added_stations)
    else:
        if body.closed_stations or body.added_stations:
            fail("增减工作站须使用周期试排。")
        plan = from_snapshot(snapshot, board_preview=True)
        stations = plan.stations if body.station_order is None else body.station_order
        entry, errors = evaluate_board(plan, [row.model_dump() for row in body.assignments], station_order=stations)
        settings = dict(v22_mode="BOARD", solver=SolveSettings().model_dump(mode="json"))
        baseline = plan.baseline
    result = exact_json(dict(candidate=entry, issues=errors))
    if request.url.path.endswith("/preview"):
        return result
    if entry is None or (errors and not body.periodic):
        fail("；".join(item["message"] for item in errors))
    issues = ([item for item in plan.issues if item not in entry["warnings"]]
              if entry["validation_status"] == "PENDING" else [
                  *plan.issues, *(item for item in entry["warnings"] if item["code"].startswith("BOARD_")),
              ])
    run = OptimizationRun(id=uuid4().hex, project_id=key, source_revision=project.revision, source_hash=fingerprint(source),
                          snapshot=snapshot, settings=settings,
                          status="COMPLETED", modifier=user.username, completed_at=timestamp(),
                          output=exact_json(dict(baseline=baseline, candidates=[entry], issues=issues)))
    draft = OptimizationDraft(run_id=run.id, candidate_id=1, name="人工调整", modifier=user.username)
    db.add(run)
    db.flush()
    db.add(draft)
    commit(db)
    return run_summary(run)


@router.get("/runs")
def runs(key: int, db: Session = Depends(get_db)):
    get_or_404(db, Project, key, "项目")
    expire_runs(db, key)
    records = db.scalars(select(OptimizationRun).filter_by(project_id=key)
                         .order_by(OptimizationRun.started_at.desc(), OptimizationRun.id.desc()))
    return [run_summary(run) for run in records]


@router.get("/runs/{run_id}")
def run_detail(key: int, run_id: str, db: Session = Depends(get_db)):
    expire_runs(db, key)
    run = get_run(db, key, run_id)
    drafts = db.scalars(select(OptimizationDraft).filter_by(run_id=run_id).order_by(OptimizationDraft.id))
    template_stale = outdated_periodic_run(run)
    if not template_stale and run.status == "COMPLETED":
        project = get_or_404(db, Project, key, "项目")
        if project.revision == run.source_revision:
            source = saved_configuration(db, project)
            effective = optimization_snapshot(db, source, one_click="quick" in run.snapshot)
            template_stale = fingerprint(effective) != fingerprint(run.snapshot)
    output = run.output
    if output:
        output = {**output, "baseline": run_baseline(run),
                  "candidates": [candidate_display(item, run.snapshot) for item in output.get("candidates", [])]}
    return {**run_summary(run), "snapshot": numbered_configuration(run.snapshot), "output": output, "template_stale": template_stale,
            "drafts": [fields(draft, DRAFT_FIELDS) for draft in drafts]}


@router.post("/runs/{run_id}/cancel")
def cancel_run(key: int, run_id: str, db: Session = Depends(get_db), user=Depends(ST_USER)):
    get_run(db, key, run_id)
    db.execute(update(OptimizationRun).where(OptimizationRun.id == run_id, OptimizationRun.status == "RUNNING")
               .values(status="CANCELLED", completed_at=timestamp()))
    commit(db)
    db.expire_all()
    return run_summary(get_run(db, key, run_id))


@router.delete("/runs/{run_id}")
def delete_run(key: int, run_id: str, body: RunDeleteInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    run = get_run(db, key, run_id)
    if run.status == "RUNNING":
        fail("正在求解的记录不能删除，请先取消或等待求解完成", 409)
    db.delete(run)
    commit(db)
    return {"deleted": run_id}


def run_baseline(run):
    return numbered_result(with_station_balance((run.output or {}).get("baseline"), run.snapshot))


def candidate_display(candidate, snapshot):
    candidate = numbered_candidate(candidate)
    return {**candidate, "result": with_station_balance(candidate["result"], snapshot,
        assignments=candidate["assignments"], schedule=candidate.get("schedule"))}


def get_candidate(run, candidate_id, *, allow_pending=False):
    candidate = next((item for item in (run.output or {}).get("candidates", []) if item["id"] == candidate_id), None)
    if run.status != "COMPLETED" or candidate is None:
        fail("未找到候选方案", 404)
    if candidate["validation_status"] != "PASSED" and not allow_pending:
        fail("方案未通过应用校验，请解决候选方案提示的问题后重新优化", 409)
    return candidate_display(candidate, run.snapshot)


def outdated_periodic_run(run):
    if run.settings.get("v22_mode") != "PERIODIC":
        return False
    return run.settings.get("periodic_engine_version") != PERIODIC_ENGINE_VERSION


@router.post("/runs/{run_id}/candidates/{candidate_id}/drafts", status_code=201)
def save_draft(key: int, run_id: str, candidate_id: int, body: DraftInput,
               db: Session = Depends(get_db), user=Depends(ST_USER)):
    project = get_or_404(db, Project, key, "项目")
    if project.archived:
        fail("项目已归档", 409)
    run = get_run(db, key, run_id)
    get_candidate(run, candidate_id, allow_pending=True)
    draft = OptimizationDraft(run_id=run.id, candidate_id=candidate_id, name=body.name, modifier=user.username)
    db.add(draft)
    commit(db)
    return fields(draft, DRAFT_FIELDS)


@router.post("/drafts/{draft_id}/apply")
def apply_draft(key: int, draft_id: int, body: ConfirmInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project = writeable(db, key, body.revision)
    draft = get_or_404(db, OptimizationDraft, draft_id, "草稿")
    run = get_run(db, key, draft.run_id)
    candidate = get_candidate(run, draft.candidate_id)
    if outdated_periodic_run(run):
        fail("排程计算口径已更新，请按当前口径重新优化。", 409)
    snapshot = saved_configuration(db, project)
    if draft.applied_revision is not None or run.source_revision != project.revision or run.source_hash != fingerprint(snapshot):
        fail("草稿已应用或源版本已变化，请从当前版本重新优化", 409)
    quick = "quick" in run.snapshot
    context = run.snapshot.get("quick") or run.snapshot.get("template_context")
    if db.get_bind().dialect.name == "sqlite":
        # Reserve the writer slot before checking shared templates against the saved run.
        locked = db.execute(update(Project).where(Project.id == key, Project.revision == body.revision)
                            .values(revision=Project.revision, updated_at=Project.updated_at)
                            .execution_options(synchronize_session=False))
        if locked.rowcount != 1:
            fail("项目已有更新，请重新优化", 409)
    effective = optimization_snapshot(db, snapshot, one_click=quick, lock_templates=True)
    if fingerprint(effective) != fingerprint(run.snapshot):
        fail("模板或工艺依据已变化，请重新优化", 409)
    if run.settings.get("v22_mode") == "PERIODIC":
        return publish_periodic(db, project, draft, run, candidate, snapshot, effective, user)
    settings = SolveSettings.model_validate(run.settings.get("solver", run.settings))
    mode = run.settings.get("v22_mode")
    active = candidate.get("station_codes", snapshot["stations"])
    relocations = candidate.get("resource_stations", {})
    layout = layout_info(snapshot)
    problem = from_snapshot(effective, board_preview=mode == "BOARD")
    if mode == "STATIONS":
        params = LayoutSearch.model_validate(run.settings["layout_search"])
        expanded = expand_stations(effective, params)
        if (len(active) not in station_counts(params, len(snapshot["stations"]))
                or active != [code for code in expanded["stations"] if code in active]
                or params.close in active or set(snapshot["stations"]) - set(active) and not params.allow_merge
                or not valid_relocations(problem, active, params, relocations)
                or any(problem.kinds[code] == "MACHINE" for code in relocations)):
            fail("工位数量或资源布局复核失败", 409)
        problem = problem_for(expanded, relocations)
    if problem.pending_ids:
        fail("方案存在类型或模板冲突，请修正后重新优化", 409)
    target = settings.target_ct or problem.target
    assignments = {row["id"]: (row["station"], row["resource"]) for row in candidate["assignments"]}
    if set(assignments) != problem.rows.keys() or len(candidate["assignments"]) != len(assignments):
        fail("草稿的工序实例不完整", 409)
    if mode == "STATIONS" and set(active) != {station for station, _ in assignments.values()}:
        fail("工作站数量或工序分配复核失败", 409)
    order = [row["id"] for row in candidate["assignments"]]
    if mode == "BOARD" or mode == "BOTTLENECK" and "reordered_stations" in candidate:
        checked, board_errors = evaluate_board(problem, candidate["assignments"],
                                               station_order=candidate.get("station_codes") if mode == "BOARD" else None)
        if board_errors or checked["validation_status"] != "PASSED" or checked["station_codes"] != active:
            fail("人工调整顺序复核失败", 409)
    result, rows, issues = problem.evaluate(tuple(assignments[key] for key in problem.ids), target,
                                            active_stations=active, order=order)
    if issues or not result["target_met"] or any(
        item["code"] in INPUT_ERRORS and not (mode == "STATIONS" and item["code"] == "SOURCE_ASSIGNMENT")
        for item in problem.issues
    ):
        fail("草稿未通过复核，请重新优化", 409)
    balance = publication_policy(snapshot, problem, rows, result, context)
    if balance is not None:
        for code in list(balance["resources"]):
            binding = balance["resources"][code]
            if code in relocations:
                binding["station"] = relocations[code]
            elif binding["station"] not in active:
                del balance["resources"][code]
        for key, rule in balance["operations"].items():
            if rule["mode"] in {"SELECTED", "FIXED"}:
                rule["stations"] = [station for station in rule["stations"] if station in active]
                if not rule["stations"]:
                    rule.update(mode="FIXED", stations=[assignments[int(key)][0]])
    project.target_ct = target
    project.revision += 1
    db.flush()
    write_graph(db, project, active, snapshot["resources"], rows, user.username, result,
                replace=True, balance=balance, station_layout=layout if mode == "STATIONS" else None)
    draft.applied_revision = project.revision
    commit(db)
    return exact_json(details(db, project))


def publish_periodic(db, project, draft, run, candidate, source, effective, user):
    from .periodic_solver import current_staff_count, verify_periodic

    mode = run.settings["periodic_mode"]
    manual = mode == "VALIDATE" and candidate.get("manual_order")
    plan = PeriodicProblem(effective, manual_resources=bool(manual))
    solution = candidate["periodic_solution"]
    solution = {**solution, "assignments": {int(key): value for key, value in solution["assignments"].items()}}
    target = Decimal(run.settings["solver"]["target_ct"] or source["target_ct"])
    board_order = None
    operations = plan.operations
    if manual:
        expected_groups = board_station_groups(plan, candidate["assignments"], run.settings.get("closed_stations", []),
                                              run.settings.get("added_stations", []))
        if expected_groups != solution["groups"]:
            fail("人工草稿的工作站增减未通过复核，请重新试排。", 409)
        plan = board_trial_problem(plan, expected_groups)
        operations = board_operations(plan, candidate["assignments"])
        board_order = [row["id"] for row in candidate["assignments"]]
    if plan.has_errors() or not operations or verify_periodic(solution, **plan.inputs(operations), target=milliseconds(target),
                                            fixed_points=mode == "MIN_STAFF", target_stations=run.settings.get("target_stations"),
                                            target_staff=run.settings.get("target_staff"),
                                            max_labor_balance_bps=labor_balance_limit_bps(run.settings)):
        fail("该候选未通过当前工艺和设备约束的周期复核，请重新优化。", 409)
    group_of = {point: lead for lead, points in solution["groups"].items() for point in points}
    if not manual and any(len({group_of[point] for point in points}) != 1 for points in plan.groups.values()):
        fail("候选只能合并相邻工作站，不能拆分已合并的工作站。", 409)
    if not manual and mode in {"MIN_STAFF", "BOTTLENECK", "VALIDATE"} and plan.groups != solution["groups"]:
        fail("候选改变了需要固定的工作站分组。", 409)
    checked = plan.candidate(solution, project.target_ct, board_order=board_order)
    if not checked["result"]["target_met"]:
        fail("试算方案超过项目目标 CT，可保留草稿供对比，请按项目目标重新优化。", 409)
    baseline_people = current_staff_count(plan.operations, plan.kinds)
    candidate_people = checked["result"]["operator_count"]
    if mode != "VALIDATE" and (candidate_people > baseline_people or
                               mode in {"MIN_STATIONS", "BOTTLENECK"} and candidate_people != baseline_people):
        fail("候选改变了当前优化模式允许的人员数量。", 409)
    result = {**checked["result"], "schedule": checked["schedule"]}
    rows = checked["assignments"]
    policy = publication_policy(source, plan.plan, rows, result, effective.get("template_context"))
    if manual:
        for code, point in board_machine_points(plan, rows).items():
            policy["resources"].setdefault(code, {"station": point})
    project.revision += 1
    db.flush()
    write_graph(db, project, plan.points, source["resources"], rows, user.username, result,
                replace=True, balance=policy, process_route=source.get("process_route"),
                periodic={**plan.config, "station_groups": solution["groups"]}, verified_periodic=True)
    draft.applied_revision = project.revision
    commit(db)
    return exact_json(details(db, project))


@router.post("/restore")
def restore_version(key: int, body: RestoreInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project = writeable(db, key, body.revision)
    record = db.scalar(select(ProjectVersion).filter_by(project_id=key, revision=body.source_revision))
    if record is None:
        fail("源项目版本不存在", 404)
    if body.source_revision == project.revision:
        fail("请选择较早的项目版本", 409)
    snapshot = with_legacy_types(db, project, record.configuration)
    rows = [{**row, "seconds": Decimal(row["seconds"])} for row in snapshot["assignments"]]
    if snapshot.get("process_route") or saved_configuration(db, project).get("process_route"):
        project.model = snapshot["model"]
    project.target_ct = Decimal(snapshot["target_ct"])
    result = calculate(snapshot["stations"], {item["code"]: item["resource_type"] for item in snapshot["resources"]},
                       rows, project.target_ct, serial_stations=snapshot.get("serial_stations"))
    if result["errors"]:
        fail("该历史版本在当前计算规则下存在无效配置，无法恢复")
    project.revision += 1
    db.flush()
    write_graph(db, project, snapshot["stations"], snapshot["resources"], rows, user.username, result,
                replace=True, balance=snapshot.get("balance"), station_layout=snapshot.get("station_layout"), restore_layout=True,
                process_route=snapshot.get("process_route"), periodic=snapshot.get("periodic"))
    commit(db)
    return exact_json(details(db, project))
