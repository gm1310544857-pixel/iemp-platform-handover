from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from .resource_codes import is_robot_code, numbered_kind

Code = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
OperationCode = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
Seconds = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=3, allow_inf_nan=False)]
ResourceType = Literal["OPERATOR", "MACHINE"]
Predecessor = Annotated[int, Field(gt=0, strict=True)]

class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")

class CategoryInput(Input):
    code: Code
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    sort_order: int = Field(default=0, ge=0, le=2147483647)
    active: bool = True

class CategoryDeleteInput(CategoryInput):
    confirmed: Literal[True]

class OperationInput(Input):
    category_id: int = Field(gt=0)
    code: OperationCode
    name: Name
    name_zh: str = Field(default="", max_length=300)
    resource_type: str | None = Field(default=None, exclude=True)  # Older clients may still send this field.
    seconds: Seconds
    remark: str = Field(default="", max_length=5000)
    active: bool = True
    reason: str = Field(default="", max_length=5000)
    version: int | None = Field(default=None, gt=0)

class OperationSelection(Input):
    ids: list[Annotated[int, Field(gt=0, le=2147483647, strict=True)]] = Field(min_length=1)

class OperationDeleteInput(Input):
    code: OperationCode
    version: int = Field(gt=0)
    confirmed: Literal[True]

class ProjectInput(Input):
    code: Code
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    model: str = Field(default="", max_length=160)
    target_ct: Seconds
    remark: str = Field(default="", max_length=5000)

class ResourceInput(Input):
    code: Code
    resource_type: ResourceType

    @model_validator(mode="after")
    def validate_code(self):
        if is_robot_code(self.code):
            raise ValueError("机器人统一使用机器编号，例如 M1")
        kind = numbered_kind(self.code)
        if kind is not None and kind != self.resource_type:
            raise ValueError("OP 编号用于人工，M 编号用于机器")
        return self

class AssignmentInput(Input):
    id: int | None = None
    copy_from_id: int | None = Field(default=None, gt=0)
    station: Code | None = None
    resource: Code | None = None
    operation_id: int | None = None
    operation_version: int | None = None
    predecessors: list[Predecessor] | None = None

class Configuration(Input):
    stations: list[Code] = Field(default_factory=list)
    resources: list[ResourceInput] = Field(default_factory=list)
    assignments: list[AssignmentInput] = Field(default_factory=list)

class ProjectSave(ProjectInput, Configuration):
    revision: int | None = Field(default=None, gt=0)

class ProjectMetadataInput(ProjectInput):
    revision: int = Field(gt=0)

class PreviewInput(Configuration):
    target_ct: Decimal | None = None
    revision: int | None = Field(default=None, gt=0)

class CloneInput(Input):
    code: Code
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    model: str | None = Field(default=None, max_length=160)
    target_ct: Seconds | None = None
    remark: str | None = Field(default=None, max_length=5000)
    update_token: str | None = Field(default=None, max_length=128)

class ArchiveInput(Input):
    archived: bool
    revision: int = Field(gt=0)

class ProjectDeleteInput(Input):
    code: Code
    revision: int = Field(gt=0)
    confirmed: Literal[True]

class Credentials(Input):
    username: Code
    password: str = Field(min_length=1, max_length=256)

UserRole = Literal["ADMIN", "READER"]
ModuleKey = Literal["standard-time", "packaging", "training", "quotation"]

class UserCreateInput(Input):
    username: Code
    password: str = Field(min_length=6, max_length=256)
    role: UserRole = "READER"
    modules: list[ModuleKey] | None = None

class UserUpdateInput(Input):
    role: UserRole | None = None
    active: bool | None = None
    password: str | None = Field(default=None, min_length=6, max_length=256)
    modules: list[ModuleKey] | None = None

class PasswordChangeInput(Input):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=6, max_length=256)

