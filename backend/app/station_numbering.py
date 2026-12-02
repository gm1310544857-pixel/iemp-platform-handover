def station_code(index):
    return f"ST{index + 1}"


def numbered_groups(groups):
    return {station_code(index): points for index, points in enumerate(groups.values())}


def numbered_configuration(configuration):
    periodic = configuration.get("periodic")
    if not periodic or not periodic.get("station_groups"):
        return configuration
    return {**configuration, "periodic": {
        **periodic, "station_groups": numbered_groups(periodic["station_groups"]),
    }}


def rename_schedule(schedule, codes):
    return [{**row, "station": codes.get(row["station"], row["station"])} for row in schedule]


def numbered_result(result):
    if not result or not result.get("periodic_validated"):
        return result
    stations = result["stations"]
    codes = {row["code"]: station_code(index) for index, row in enumerate(stations)}
    if all(old == new for old, new in codes.items()):
        return result
    normalized = {
        **result,
        "stations": [{**row, "code": codes[row["code"]]} for row in stations],
        "bottleneck_stations": [codes.get(code, code) for code in result["bottleneck_stations"]],
    }
    if "schedule" in result:
        normalized["schedule"] = rename_schedule(result["schedule"], codes)
    return normalized


def numbered_candidate(candidate):
    groups = candidate.get("station_groups")
    if not groups:
        return candidate
    numbered = numbered_groups(groups)
    if list(groups) == list(numbered):
        return candidate
    codes = dict(zip(groups, numbered))
    solution = candidate["periodic_solution"]
    return {
        **candidate, "station_groups": numbered, "station_codes": list(numbered),
        "result": numbered_result(candidate["result"]),
        "schedule": rename_schedule(candidate["schedule"], codes),
        "periodic_solution": {
            **solution, "groups": numbered,
            "assignments": {
                key: {**row, "station": codes.get(row["station"], row["station"])}
                for key, row in solution["assignments"].items()
            },
        },
    }
