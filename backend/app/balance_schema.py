from decimal import Decimal
from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from .schemas import Code, Input, Predecessor, ResourceType, Seconds

OperationKey = Annotated[int, Field(gt=0)]
Strategy = Literal["MIN_CHANGE", "MAX_BALANCE", "MIN_STAFF"]


class OperationConstraint(Input):
    predecessors: list[Predecessor] = Field(default_factory=list)
    mode: Literal["FIXED", "SELECTED", "ALL", "CAPABILITY"] = "FIXED"
    stations: list[Code] = Field(default_factory=list)
    capabilities: list[Code] = Field(default_factory=list)
    locked: bool = False
    group: Code | None = None
    confirmed: bool = False
    time_kind: ResourceType | None = None
    notes: str = Field(default="", max_length=3000)
    required_qualifications: list[Code] = Field(default_factory=list)
    template_override: bool = False


class ResourceBinding(Input):
    station: Code
    capabilities: list[Code] = Field(default_factory=list)
    qualified_categories: list[Code] = Field(default_factory=list)


class BalancePolicy(Input):
    schema_version: Literal[1] = 1
    operations: dict[OperationKey, OperationConstraint] = Field(default_factory=dict)
    resources: dict[str, ResourceBinding] = Field(default_factory=dict)
    parallel_stations: list[Code] = Field(default_factory=list)


class SavedBalancePolicy(BalancePolicy):
    # Older versions recorded synthetic local scheduling edges by assignment ID.
    # This metadata is loaded from snapshots, never accepted from an editor.
    generated_predecessors: dict[OperationKey, list[Predecessor]] = Field(default_factory=dict, exclude=True)
    project_predecessors: dict[OperationKey, list[Predecessor]] = Field(default_factory=dict, exclude=True)


class SolveSettings(Input):
    strategy: Strategy = "MIN_CHANGE"
    target_ct: Seconds | None = None
    max_moves: Annotated[int, Field(ge=0, strict=True)] | None = None
    allow_cross_station: bool = True
    allow_reassign: bool = False
    allow_groups: bool = False
    seed: int = Field(default=37, ge=0, le=2**32 - 1)


class RevisionInput(Input):
    revision: Predecessor


class PolicyInput(RevisionInput):
    policy: BalancePolicy


class StartInput(RevisionInput):
    settings: SolveSettings


class ConfirmInput(RevisionInput):
    confirmed: Literal[True]


class RunDeleteInput(Input):
    confirmed: Literal[True]


class RestoreInput(ConfirmInput):
    source_revision: Predecessor


class DraftInput(Input):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]



class TemplateRule(Input):
    operation_version: Predecessor
    predecessor_operation_ids: list[Predecessor] = Field(default_factory=list)
    mode: Literal["FIXED", "SELECTED", "ALL", "CAPABILITY"] = "FIXED"
    stations: list[Code] = Field(default_factory=list)
    capabilities: list[Code] = Field(default_factory=list)
    required_qualifications: list[Code] = Field(default_factory=list)
    allow_move: bool = False
    group: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)] | None = None
    time_kind: ResourceType | None = None
    parallel_allowed: bool | None = None
    confirmed: bool = False
    notes: str = Field(default="", max_length=3000)


class TemplateInput(Input):
    revision: Annotated[int, Field(ge=0, strict=True)]
    rules: dict[OperationKey, TemplateRule]

class StationLayout(Input):
    name: str = Field(default="", max_length=160)
    physical_location: str = Field(default="", max_length=160)
    active: bool = False
    order: int = Field(default=99999, ge=0, le=99999)
    operators: list[Code] = Field(default_factory=list)
    machines: list[Code] = Field(default_factory=list)
    capabilities: list[Code] = Field(default_factory=list)


class TimePhase(Input):
    resource: Code
    seconds: Seconds


class LayoutInput(RevisionInput):
    stations: dict[Code, StationLayout]
    phases: dict[OperationKey, list[TimePhase]] | None = None


class LayoutSearch(RevisionInput):
    mode: Literal["AUTO", "KEEP", "EXACT"] = "AUTO"
    objective: Literal["BALANCE", "STATIONS", "COMBINED"] = "STATIONS"
    count: int | None = Field(default=None, ge=1, le=200)
    minimum: int | None = Field(default=None, ge=1, le=200)
    maximum: int | None = Field(default=None, ge=1, le=200)
    allow_add: bool = False
    allow_merge: bool = True
    allow_reassign: bool = True
    allow_machine_move: bool = False
    close: Code | None = None


class BoardAssignment(Input):
    id: Predecessor
    station: Code
    resource: Code


class BoardInput(RevisionInput):
    assignments: list[BoardAssignment] = Field(max_length=2000)
    station_order: list[Code] | None = Field(default=None, max_length=2000)
    closed_stations: list[Code] = Field(default_factory=list, max_length=2000)
    added_stations: list[Code] = Field(default_factory=list, max_length=2000)
    periodic: bool = False


COMBINED_PERIODIC_MODES = {"STATIONS_FIRST", "STAFF_FIRST", "PARETO"}
STATION_TARGET_MODES = COMBINED_PERIODIC_MODES | {"MIN_STATIONS"}
STAFF_TARGET_MODES = COMBINED_PERIODIC_MODES | {"MIN_STAFF"}


class PeriodicStart(RevisionInput):
    mode: Literal["MIN_STATIONS", "MIN_STAFF", "STATIONS_FIRST", "STAFF_FIRST", "PARETO", "BOTTLENECK"]
    target_ct: Seconds | None = None
    target_stations: Annotated[int, Field(strict=True, ge=1)] | None = None
    target_staff: Annotated[int, Field(strict=True, ge=0)] | None = None
    max_labor_balance_pct: Annotated[Decimal, Field(gt=0, le=100, decimal_places=2)] = Decimal("85")
