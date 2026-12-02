from collections import defaultdict

from sqlalchemy import select

from .balance import local_predecessors
from .models import Category, Operation
from .process_route import STANDARD_CHAINS, route_key, standard_chain
from .route_schema import FreeOperation, RouteDefinition


TURN_OVER = "TURN-Over"
STANDARD_CATEGORY_ORDER = ("PUMP", "SWEDGE", "HLT", *STANDARD_CHAINS)


def pad_rules(source):
    kinds = {row["code"]: row["resource_type"] for row in source["resources"]}
    rules = {}
    for row in source["assignments"]:
        if row["category"] != "PAD":
            continue
        time_kind = row.get("legacy_resource_type")
        verified = time_kind in {"OPERATOR", "MACHINE"} and time_kind == kinds.get(row["resource"])
        rules[route_key(row)] = FreeOperation(time_kind=time_kind if verified else None, confirmed=verified)
    return rules


def current_route_definition(source):
    published = source.get("process_route", {}).get("definition")
    if published is not None:
        return published
    rows = source["assignments"]
    free = pad_rules(source)
    by_id = {row["id"]: route_key(row) for row in rows}
    edges = {(by_id[parent], by_id[child]) for child, parents in local_predecessors(rows).items() for parent in parents}
    last_by_resource = {}
    for row in rows:
        key, slot = route_key(row), (row["station"], row["resource"])
        if key in free or row.get("phases"):
            continue
        if slot in last_by_resource:
            edges.add((last_by_resource[slot], key))
        last_by_resource[slot] = key
    return RouteDefinition(edges=sorted(edges), free=free).model_dump(mode="json")


def builtin_preset(db, source):
    prior = source.get("process_route", {}).get("definition", {})
    excluded = prior.get("excluded", [])
    blocked = set(excluded)
    retained = {route_key(row) for row in source["assignments"]} | blocked
    additions = {key: value for key, value in prior.get("additions", {}).items() if key in retained}
    definition = RouteDefinition(additions=additions, excluded=excluded).model_dump(mode="json")
    saved = defaultdict(list)
    for row in source["assignments"]:
        saved[row["category"]].append(row)
    library = defaultdict(dict)
    for category, op in db.execute(select(Category.code, Operation).join(Category).where(
            Category.code.in_(STANDARD_CATEGORY_ORDER), Category.active.is_(True), Operation.active.is_(True)
    ).order_by(Operation.id)):
        library[category][op.code] = op

    categories, notices, choices = [], [], {}
    for category in STANDARD_CATEGORY_ORDER:
        existing = {}
        for row in saved[category]:
            existing.setdefault(row["code"], row)
        codes = dict.fromkeys([*library[category], *existing])
        if not codes:
            continue
        chain = standard_chain(category, codes, existing)
        if any(step not in codes if isinstance(step, str) else not any(code in codes for code in step[2]) for step in chain):
            notices.append(f"{category} 缺少内置规则所需的标准工序，请核对工时库。")
            continue
        def key_for(code, anchor, *, optional=False):
            if code in existing:
                key = route_key(existing[code])
                blocked.discard(key)
                return key
            operation = library[category][code]
            key = f"new:{operation.id}"
            blocked.discard(key)
            definition["additions"][key] = {"operation_id": operation.id,
                                            "station": None if optional or anchor is None else anchor["station"],
                                            "resource": None if optional or anchor is None else anchor["resource"]}
            return key

        endpoints, missing_fixed = [], []
        # Use adjacent saved steps as the proposed placement for a missing step.
        anchor = next(iter(existing.values()), None)
        for step in chain:
            if isinstance(step, str):
                if step in existing:
                    anchor = existing[step]
                else:
                    missing_fixed.append(step)
                endpoints.append(key_for(step, anchor))
                continue
            group_id, label, candidates = step
            if group_id == "g:turn-hs" and TURN_OVER in codes:
                key = key_for(TURN_OVER, anchor, optional=True)
                definition["optional"][key] = TURN_OVER in existing
                endpoints.append(key)
            options = [code for code in candidates if code in codes]
            selected = [code for code in options if code in existing]
            if selected:
                anchor = existing[selected[0]]
            keys = [key_for(code, anchor) for code in options]
            if len(keys) == 1:
                endpoints.append(keys[0])
                if not selected:
                    missing_fixed.append(options[0])
                continue
            definition["groups"].append({"id": group_id, "name": label, "options": keys})
            endpoints.append(group_id)
            if len(selected) == 1:
                choices[group_id] = route_key(existing[selected[0]])
            else:
                notices.append(f"{label} 无法从当前项目确定唯一分支，请选择实际工序。")
        definition["edges"].extend([left, right] for left, right in zip(endpoints, endpoints[1:]))
        categories.append(category)
        if missing_fixed:
            notices.append(f"{category} 的标准路线包含工艺配置尚未选择的工序 {'、'.join(missing_fixed)}。")

    new_pad = {key: rule.model_dump(mode="json") for key, rule in pad_rules(source).items()}
    if new_pad:
        definition["free"].update(new_pad)
        categories.append("PAD")

    if definition["groups"] and not definition["profiles"]:
        definition["profiles"] = [{"id": "p:current", "name": "当前产品", "model": source["model"], "choices": {}}]
        definition["selected_profile"] = "p:current"
    for profile in definition["profiles"]:
        if profile["id"] == definition["selected_profile"]:
            profile["choices"].update(choices)
    definition["excluded"] = [key for key in excluded if key in blocked]
    definition["confirmed"] = False
    return {"definition": definition, "categories": categories, "notices": notices} if categories or notices else None
