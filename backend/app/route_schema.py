from pydantic import Field, model_validator

from .balance_schema import RevisionInput
from .schemas import Code, Input, Predecessor, ResourceType


class RouteNode(Input):
    operation_id: Predecessor
    station: Code | None = None
    resource: Code | None = None


class RouteAssignment(Input):
    station: Code
    resource: Code


class ChoiceGroup(Input):
    id: Code
    name: Code
    options: list[Code] = Field(min_length=1, max_length=100)


class RouteProfile(Input):
    id: Code
    name: Code
    model: str = Field(default="", max_length=160)
    bom: str = Field(default="", max_length=160)
    conditions: list[Code] = Field(default_factory=list)
    choices: dict[Code, Code] = Field(default_factory=dict)


class ConditionRule(Input):
    models: list[Code] = Field(default_factory=list)
    boms: list[Code] = Field(default_factory=list)
    requires: list[Code] = Field(default_factory=list)

    @model_validator(mode="after")
    def require_predicate(self):
        if not (self.models or self.boms or self.requires):
            raise ValueError("条件工序必须设置型号、BOM 或生产条件")
        return self


class FreeOperation(Input):
    required: bool = True
    allow_cross_station: bool = True
    stations: list[Code] = Field(default_factory=list)
    capabilities: list[Code] = Field(default_factory=list)
    qualifications: list[Code] = Field(default_factory=list)
    time_kind: ResourceType | None = None
    movable: bool = True
    confirmed: bool = False


class RouteDefinition(Input):
    additions: dict[Code, RouteNode] = Field(default_factory=dict)
    excluded: list[Code] = Field(default_factory=list, max_length=5000)
    edges: list[tuple[Code, Code]] = Field(default_factory=list, max_length=5000)
    groups: list[ChoiceGroup] = Field(default_factory=list, max_length=200)
    free: dict[Code, FreeOperation] = Field(default_factory=dict)
    conditional: dict[Code, ConditionRule] = Field(default_factory=dict)
    optional: dict[Code, bool] = Field(default_factory=dict)
    profiles: list[RouteProfile] = Field(default_factory=list, max_length=200)
    selected_profile: Code | None = None
    configuration_only: bool = False
    confirmed: bool = False


class RouteDraftInput(RevisionInput):
    definition: RouteDefinition


class RouteDraftAssignments(RevisionInput):
    assignments: dict[Code, RouteAssignment] = Field(min_length=1, max_length=5000)
