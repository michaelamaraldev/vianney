from datetime import datetime

from pydantic import BaseModel, Field, field_validator

from app.models.enums import ApprovalFlowModeEnum, RequireQuoteModeEnum, RoleEnum


class AdminUserRead(BaseModel):
    id: int
    username: str
    full_name: str
    email: str | None = None
    department_id: int | None = None
    department_name: str | None = None
    roles: list[RoleEnum]
    must_change_password: bool
    is_active: bool
    created_at: datetime


class AdminUserCreate(BaseModel):
    username: str = Field(..., min_length=2, max_length=64)
    full_name: str = Field(..., min_length=2, max_length=150)
    email: str | None = Field(default=None, max_length=255)
    department_id: int | None = None
    roles: list[RoleEnum] = Field(..., min_length=1)
    temporary_password: str | None = Field(default=None, max_length=128)

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if len(cleaned) < 2:
            raise ValueError("O nome de usuário deve ter pelo menos 2 caracteres.")
        if any(ch.isspace() for ch in cleaned):
            raise ValueError("O nome de usuário não pode conter espaços.")
        return cleaned

    @field_validator("full_name")
    @classmethod
    def normalize_full_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("O nome completo deve ter pelo menos 2 caracteres.")
        return cleaned

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().lower()
        return cleaned or None

    @field_validator("temporary_password")
    @classmethod
    def validate_temporary_password(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if len(cleaned) < 6:
            raise ValueError("A senha temporária deve ter pelo menos 6 caracteres.")
        return cleaned


class AdminUserCreateResponse(BaseModel):
    user: AdminUserRead
    temporary_password: str


class AdminUserUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=150)
    email: str | None = Field(default=None, max_length=255)
    department_id: int | None = None
    roles: list[RoleEnum] | None = Field(default=None, min_length=1)
    is_active: bool | None = None

    @field_validator("full_name")
    @classmethod
    def normalize_full_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("O nome completo deve ter pelo menos 2 caracteres.")
        return cleaned

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().lower()
        return cleaned or None


class AdminResetPasswordPayload(BaseModel):
    temporary_password: str | None = Field(default=None, max_length=128)

    @field_validator("temporary_password")
    @classmethod
    def validate_temporary_password(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if len(cleaned) < 6:
            raise ValueError("A senha temporária deve ter pelo menos 6 caracteres.")
        return cleaned


class AdminPasswordResetResponse(BaseModel):
    user_id: int
    username: str
    full_name: str
    temporary_password: str


class AdminCategoryCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=255)
    sort_order: int = 0

    @field_validator("name")
    @classmethod
    def normalize_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("O nome da categoria deve ter pelo menos 2 caracteres.")
        return cleaned

    @field_validator("description")
    @classmethod
    def normalize_description(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class AdminCategoryUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=255)
    sort_order: int | None = None
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def normalize_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("O nome da categoria deve ter pelo menos 2 caracteres.")
        return cleaned

    @field_validator("description")
    @classmethod
    def normalize_description(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class AdminDepartmentCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    manager_user_id: int | None = None

    @field_validator("name")
    @classmethod
    def normalize_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("O nome do departamento deve ter pelo menos 2 caracteres.")
        return cleaned


class AdminDepartmentUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    manager_user_id: int | None = None
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def normalize_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("O nome do departamento deve ter pelo menos 2 caracteres.")
        return cleaned


class SystemSettingsUpdate(BaseModel):
    organization_name: str = Field(..., min_length=2, max_length=150)
    require_quote_on_create: RequireQuoteModeEnum
    approval_flow_mode: ApprovalFlowModeEnum
    enable_departments: bool
    enable_stock: bool = True
    enable_email_notifications: bool = True
    auto_approve_limit_brl: float = Field(..., ge=0.0)

    @field_validator("organization_name")
    @classmethod
    def normalize_org_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("O nome da organização deve ter pelo menos 2 caracteres.")
        return cleaned
