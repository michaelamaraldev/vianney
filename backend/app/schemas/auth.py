from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import ApprovalFlowModeEnum, RequireQuoteModeEnum, RoleEnum


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=64)
    password: str = Field(..., min_length=1, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=6, max_length=128)


class DepartmentSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str


class UserSessionRead(BaseModel):
    id: int
    username: str
    full_name: str
    email: str | None = None
    department: DepartmentSummary | None = None
    roles: list[RoleEnum]
    must_change_password: bool
    is_active: bool


class PublicSystemSettingsRead(BaseModel):
    organization_name: str
    require_quote_on_create: RequireQuoteModeEnum
    approval_flow_mode: ApprovalFlowModeEnum
    enable_departments: bool
    enable_stock: bool = True
    enable_email_notifications: bool = True
    auto_approve_limit_brl: float = 0.0


class SessionInfoRead(BaseModel):
    user: UserSessionRead
    settings: PublicSystemSettingsRead
