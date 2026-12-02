from collections import defaultdict
from decimal import Decimal

from .balance import local_predecessors
from .process_route import route_parents


def remap_policy(policy, rows, saved_rows):
    if not policy:
        return None
    ids = {str(old["id"]): new["id"] for old, new in zip(rows, saved_rows)}
    result = {
        **policy,
        "operations": {
            str(ids[key]): {**rule, "predecessors": [ids[str(parent)] for parent in rule["predecessors"] if str(parent) in ids]}
            for key, rule in policy["operations"].items() if key in ids
        },
    }
    for field in ("generated_predecessors", "project_predecessors"):
        legacy = result.pop(field, {})
        remapped = {str(ids[key]): [ids[str(parent)] for parent in parents if str(parent) in ids]
                    for key, parents in legacy.items() if key in ids}
        if remapped := {key: parents for key, parents in remapped.items() if parents}:
            result[field] = remapped
    return result


def independent_rule_parents(rule, projected_parents):
    parents = set(rule["predecessors"])
    # Older publications copied route-derived local predecessors into unconfirmed rules.
    # An independently confirmed policy may deliberately contain the same relation.
    return parents if rule["confirmed"] else parents.difference(projected_parents)


def reconcile_policy(previous, current):
    """Carry confirmed facts across an ordinary edit only while their inputs still match."""
    if not previous or not (policy := previous.get("balance")):
        return None
    old_rows = {row["id"]: row for row in previous["assignments"]}
    rows = {row["id"]: row for row in current["assignments"]}
    old_local = local_predecessors(previous["assignments"])
    local = local_predecessors(current["assignments"])
    old_route = route_parents(previous.get("process_route"), old_rows.values(), route_only=True)
    route = route_parents(current.get("process_route"), rows.values(), route_only=True)
    old_generated = {int(key): set(parents) for key, parents in policy.get("generated_predecessors", {}).items()}
    generated = {key: parents.intersection(old_local.get(key, ()), local.get(key, ()))
                 for key, parents in old_generated.items() if key in rows}
    old_cross = {int(key): set(parents) for key, parents in policy.get("project_predecessors", {}).items()}
    cross_station = {key: parents.intersection(rows) for key, parents in old_cross.items() if key in rows}
    old_kinds = {item["code"]: item["resource_type"] for item in previous["resources"]}
    kinds = {item["code"]: item["resource_type"] for item in current["resources"]}
    stations = set(current["stations"])
    origins, old_origins = defaultdict(set), defaultdict(set)
    for row in rows.values():
        origins[row["resource"]].add(row["station"])
    for row in old_rows.values():
        old_origins[row["resource"]].add(row["station"])
    bindings = {code: binding for code, binding in policy["resources"].items()
                if code in kinds and kinds[code] == old_kinds[code]
                and binding["station"] in stations
                and (origins[code] == old_origins[code] or origins[code] <= {binding["station"]})}
    affected = {key for key, row in rows.items() if key not in old_rows
                or any(row.get(field) != old_rows[key].get(field) for field in
                       ("station", "resource", "category", "operation_version", "legacy_resource_type"))
                or Decimal(row["seconds"]) != Decimal(old_rows[key]["seconds"])
                or kinds[row["resource"]] != old_kinds.get(row["resource"])}
    operations = {}
    for key, source in policy["operations"].items():
        identity = int(key)
        if identity not in rows:
            continue
        before = (set(old_local[identity]) - old_generated.get(identity, set()) - old_route[identity]) | old_cross.get(identity, set())
        after = (set(local[identity]) - generated.get(identity, set()) - route[identity]) | cross_station.get(identity, set())
        independent = independent_rule_parents(source, old_route[identity])
        predecessors = sorted(((independent - (before - after)) | (after - before)) & rows.keys())
        allowed = [station for station in source["stations"] if station in stations]
        valid_mode = source["mode"] not in {"FIXED", "SELECTED"} or bool(allowed)
        operations[key] = {
            **source, "predecessors": predecessors,
            "confirmed": source["confirmed"] and identity not in affected and before == after
            and predecessors == sorted(source["predecessors"]) and not affected.intersection(predecessors)
            and allowed == source["stations"],
            "mode": source["mode"] if valid_mode else "FIXED",
            "stations": allowed if valid_mode else [rows[identity]["station"]],
        }
    touched_stations = {row["station"] for key, row in old_rows.items() if key not in rows or key in affected}
    touched_stations.update(rows[key]["station"] for key in affected)
    if previous["stations"] != current["stations"]:
        touched_stations.update(stations)
    result = {**policy, "operations": operations, "resources": bindings,
              "parallel_stations": [station for station in policy["parallel_stations"]
                                    if station in stations and station not in touched_stations]}
    for field, values in (("generated_predecessors", generated), ("project_predecessors", cross_station)):
        result.pop(field, None)
        if entries := {str(key): sorted(parents) for key, parents in values.items() if parents}:
            result[field] = entries
    return result


def serial_stations_for(previous, stations, kinds, rows):
    """Keep the published scheduling rule and require serial execution after work changes."""
    if not previous or "serial_stations" not in previous:
        return None
    serial = set(previous["serial_stations"])
    old_kinds = {resource["code"]: resource["resource_type"] for resource in previous["resources"]}

    def work_by_station(items, resource_kinds):
        work = defaultdict(list)
        for row in items:
            seconds = row["seconds"]
            work[row["station"]].append((row.get("id"), row.get("operation_id"), row.get("operation_version"),
                                          row["resource"], resource_kinds.get(row["resource"]),
                                          Decimal(seconds) if seconds is not None else None))
        return work

    before = work_by_station(previous["assignments"], old_kinds)
    after = work_by_station(rows, kinds)
    return [station for station in stations if station in serial or before[station] != after[station]]
