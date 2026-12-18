import secrets
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_db, require_roles
from app.core.config import settings
from app.core.security import hash_password
from app.models.entities import Category, Department, User, UserRole
from app.models.enums import RoleEnum
from app.schemas.admin import (
    AdminCategoryCreate,
    AdminCategoryUpdate,
    AdminDepartmentCreate,
    AdminDepartmentUpdate,
    AdminPasswordResetResponse,
    AdminResetPasswordPayload,
    AdminUserCreate,
    AdminUserCreateResponse,
    AdminUserRead,
    AdminUserUpdate,
    SystemSettingsUpdate,
)
from app.schemas.catalog import CategoryRead, DepartmentRead
from app.services.settings_service import get_all_system_settings, upsert_system_setting

router = APIRouter(prefix="/admin", tags=["admin"])

_READABLE_PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789"


def _generate_temporary_password(length: int = 8) -> str:
    return "".join(secrets.choice(_READABLE_PASSWORD_ALPHABET) for _ in range(length))


def _to_admin_user_read(user: User) -> AdminUserRead:
    return AdminUserRead(
        id=user.id,
        username=user.username,
        full_name=user.full_name,
        email=user.email,
        department_id=user.department_id,
        department_name=user.department.name if user.department is not None else None,
        roles=[RoleEnum(r) for r in user.roles],
        must_change_password=user.must_change_password,
        is_active=user.is_active,
        created_at=user.created_at,
    )


def _count_other_active_admins(db: Session, exclude_user_id: int) -> int:
    return (
        db.query(User.id)
        .join(UserRole, UserRole.user_id == User.id)
        .filter(
            User.is_active.is_(True),
            User.id != exclude_user_id,
            UserRole.role == RoleEnum.ADMIN.value,
        )
        .distinct()
        .count()
    )


def _load_user_or_404(db: Session, user_id: int) -> User:
    user = (
        db.query(User)
        .options(joinedload(User.department), joinedload(User.role_entries))
        .filter(User.id == user_id)
        .first()
    )
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Usuário não encontrado.",
        )
    return user


# --- Usuários ---


@router.get("/users", response_model=list[AdminUserRead])
def list_admin_users(
    _admin_user: User = Depends(require_roles(RoleEnum.ADMIN)),
    db: Session = Depends(get_db),
) -> list[AdminUserRead]:
    users = (
        db.query(User)
        .options(joinedload(User.department), joinedload(User.role_entries))
        .order_by(User.full_name.asc(), User.id.asc())
        .all()
    )
    return [_to_admin_user_read(u) for u in users]


@router.post("/users", response_model=AdminUserCreateResponse, status_code=status.HTTP_201_CREATED)
def create_admin_user(
    payload: AdminUserCreate,
    _admin_user: User = Depends(require_roles(RoleEnum.ADMIN)),
    db: Session = Depends(get_db),
) -> AdminUserCreateResponse:
    existing_username = (
        db.query(User).filter(func.lower(User.username) == payload.username).first()
    )
    if existing_username is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Já existe um usuário com este nome de acesso.",
        )

    if payload.email is not None:
        existing_email = (
            db.query(User).filter(func.lower(User.email) == payload.email).first()
        )
        if existing_email is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Já existe um usuário cadastrado com este e-mail.",
            )

    if payload.department_id is not None:
        department = db.get(Department, payload.department_id)
        if department is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Departamento informado não encontrado.",
            )

    temp_password = payload.temporary_password or _generate_temporary_password()
    unique_roles = sorted({role.value for role in payload.roles})

    user = User(
        username=payload.username,
        full_name=payload.full_name,
        email=payload.email,
        password_hash=hash_password(temp_password),
        department_id=payload.department_id,
        must_change_password=True,
        is_active=True,
        token_version=1,
    )
    user.role_entries = [UserRole(role=role_val) for role_val in unique_roles]
    db.add(user)
    db.commit()

    created = _load_user_or_404(db, user.id)
    return AdminUserCreateResponse(
        user=_to_admin_user_read(created),
        temporary_password=temp_password,
    )


@router.patch("/users/{user_id}", response_model=AdminUserRead)
def update_admin_user(
    user_id: int,
    payload: AdminUserUpdate,
    current_admin: User = Depends(require_roles(RoleEnum.ADMIN)),
    db: Session = Depends(get_db),
) -> AdminUserRead:
    user = _load_user_or_404(db, user_id)
    fields_set = payload.model_fields_set

    current_roles = set(user.roles)
    next_roles = (
        {role.value for role in payload.roles}
        if "roles" in fields_set and payload.roles is not None
        else current_roles
    )
    next_is_active = (
        payload.is_active
        if "is_active" in fields_set and payload.is_active is not None
        else user.is_active
    )

    # Regra de segurança 1: admin não pode desativar a si mesmo
    if user.id == current_admin.id and next_is_active is False:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Você não pode desativar o seu próprio usuário.",
        )

    # Regra de segurança 2: impedir remover ADMIN ou desativar o último ADMIN ativo
    was_active_admin = user.is_active and (RoleEnum.ADMIN.value in current_roles)
    will_be_active_admin = next_is_active and (RoleEnum.ADMIN.value in next_roles)
    if was_active_admin and not will_be_active_admin:
        if _count_other_active_admins(db, exclude_user_id=user.id) == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Não é possível desativar ou remover o papel de Administrador do último administrador ativo.",
            )

    if "email" in fields_set and payload.email is not None:
        duplicate_email = (
            db.query(User)
            .filter(func.lower(User.email) == payload.email, User.id != user.id)
            .first()
        )
        if duplicate_email is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Já existe outro usuário cadastrado com este e-mail.",
            )

    if "department_id" in fields_set and payload.department_id is not None:
        department = db.get(Department, payload.department_id)
        if department is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Departamento informado não encontrado.",
            )

    should_bump_token = False

    if "full_name" in fields_set and payload.full_name is not None:
        user.full_name = payload.full_name

    if "email" in fields_set:
        user.email = payload.email

    if "department_id" in fields_set:
        user.department_id = payload.department_id

    if "is_active" in fields_set and payload.is_active is not None:
        if user.is_active and not payload.is_active:
            should_bump_token = True
        user.is_active = payload.is_active

    if "roles" in fields_set and payload.roles is not None and next_roles != current_roles:
        user.role_entries = [entry for entry in user.role_entries if entry.role in next_roles]
        existing_remaining = {entry.role for entry in user.role_entries}
        for role_val in sorted(next_roles - existing_remaining):
            user.role_entries.append(UserRole(role=role_val))
        should_bump_token = True

    if should_bump_token:
        user.token_version += 1

    db.commit()
    updated = _load_user_or_404(db, user.id)
    return _to_admin_user_read(updated)


@router.post("/users/{user_id}/reset-password", response_model=AdminPasswordResetResponse)
def reset_admin_user_password(
    user_id: int,
    payload: AdminResetPasswordPayload | None = Body(default=None),
    _admin_user: User = Depends(require_roles(RoleEnum.ADMIN)),
    db: Session = Depends(get_db),
) -> AdminPasswordResetResponse:
    user = _load_user_or_404(db, user_id)
    temp_password = (
        payload.temporary_password
        if payload is not None and payload.temporary_password is not None
        else _generate_temporary_password()
    )

    user.password_hash = hash_password(temp_password)
    user.must_change_password = True
    user.token_version += 1
    db.commit()

    return AdminPasswordResetResponse(
        user_id=user.id,
        username=user.username,
        full_name=user.full_name,
        temporary_password=temp_password,
    )


# --- Categorias ---


@router.get("/categories", response_model=list[CategoryRead])
def list_admin_categories(
    _admin_user: User = Depends(require_roles(RoleEnum.COMPRADOR)),
    db: Session = Depends(get_db),
) -> list[Category]:
    return (
        db.query(Category)
        .order_by(Category.sort_order.asc(), Category.name.asc())
        .all()
    )


@router.post("/categories", response_model=CategoryRead, status_code=status.HTTP_201_CREATED)
def create_admin_category(
    payload: AdminCategoryCreate,
    _admin_user: User = Depends(require_roles(RoleEnum.COMPRADOR)),
    db: Session = Depends(get_db),
) -> Category:
    existing = (
        db.query(Category)
        .filter(func.lower(Category.name) == payload.name.lower())
        .first()
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Já existe uma categoria com este nome.",
        )

    category = Category(
        name=payload.name,
        description=payload.description,
        sort_order=payload.sort_order,
        is_active=True,
    )
    db.add(category)
    db.commit()
    db.refresh(category)
    return category


@router.patch("/categories/{category_id}", response_model=CategoryRead)
def update_admin_category(
    category_id: int,
    payload: AdminCategoryUpdate,
    _admin_user: User = Depends(require_roles(RoleEnum.COMPRADOR)),
    db: Session = Depends(get_db),
) -> Category:
    category = db.get(Category, category_id)
    if category is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Categoria não encontrada.",
        )

    fields_set = payload.model_fields_set

    if "name" in fields_set and payload.name is not None:
        duplicate = (
            db.query(Category)
            .filter(func.lower(Category.name) == payload.name.lower(), Category.id != category.id)
            .first()
        )
        if duplicate is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Já existe outra categoria com este nome.",
            )
        category.name = payload.name

    if "description" in fields_set:
        category.description = payload.description

    if "sort_order" in fields_set and payload.sort_order is not None:
        category.sort_order = payload.sort_order

    if "is_active" in fields_set and payload.is_active is not None:
        category.is_active = payload.is_active

    db.commit()
    db.refresh(category)
    return category


# --- Departamentos ---


@router.get("/departments", response_model=list[DepartmentRead])
def list_admin_departments(
    _admin_user: User = Depends(require_roles(RoleEnum.ADMIN)),
    db: Session = Depends(get_db),
) -> list[Department]:
    return db.query(Department).order_by(Department.name.asc()).all()


@router.post("/departments", response_model=DepartmentRead, status_code=status.HTTP_201_CREATED)
def create_admin_department(
    payload: AdminDepartmentCreate,
    _admin_user: User = Depends(require_roles(RoleEnum.ADMIN)),
    db: Session = Depends(get_db),
) -> Department:
    existing = (
        db.query(Department)
        .filter(func.lower(Department.name) == payload.name.lower())
        .first()
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Já existe um departamento com este nome.",
        )

    if payload.manager_user_id is not None:
        manager = db.get(User, payload.manager_user_id)
        if manager is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Usuário responsável informado não encontrado.",
            )

    department = Department(
        name=payload.name,
        manager_user_id=payload.manager_user_id,
        is_active=True,
    )
    db.add(department)
    db.commit()
    db.refresh(department)
    return department


@router.patch("/departments/{department_id}", response_model=DepartmentRead)
def update_admin_department(
    department_id: int,
    payload: AdminDepartmentUpdate,
    _admin_user: User = Depends(require_roles(RoleEnum.ADMIN)),
    db: Session = Depends(get_db),
) -> Department:
    department = db.get(Department, department_id)
    if department is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Departamento não encontrado.",
        )

    fields_set = payload.model_fields_set

    if "name" in fields_set and payload.name is not None:
        duplicate = (
            db.query(Department)
            .filter(func.lower(Department.name) == payload.name.lower(), Department.id != department.id)
            .first()
        )
        if duplicate is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Já existe outro departamento com este nome.",
            )
        department.name = payload.name

    if "manager_user_id" in fields_set:
        if payload.manager_user_id is not None:
            manager = db.get(User, payload.manager_user_id)
            if manager is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Usuário responsável informado não encontrado.",
                )
        department.manager_user_id = payload.manager_user_id

    if "is_active" in fields_set and payload.is_active is not None:
        department.is_active = payload.is_active

    db.commit()
    db.refresh(department)
    return department


# --- Configurações do Sistema ---


def _build_admin_settings_response(db: Session) -> dict[str, Any]:
    data = get_all_system_settings(db)
    provider = settings.get_email_provider()
    data["email_provider"] = provider
    data["email_provider_configured"] = provider != "none"
    return data


@router.get("/settings")
def read_admin_settings(
    _admin_user: User = Depends(require_roles(RoleEnum.ADMIN)),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return _build_admin_settings_response(db)


@router.put("/settings")
def update_admin_settings(
    payload: SystemSettingsUpdate,
    _admin_user: User = Depends(require_roles(RoleEnum.ADMIN)),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    upsert_system_setting(db, "organization_name", payload.organization_name)
    upsert_system_setting(db, "require_quote_on_create", payload.require_quote_on_create.value)
    upsert_system_setting(db, "approval_flow_mode", payload.approval_flow_mode.value)
    upsert_system_setting(db, "enable_departments", payload.enable_departments)
    upsert_system_setting(db, "enable_stock", payload.enable_stock)
    upsert_system_setting(db, "enable_email_notifications", payload.enable_email_notifications)
    upsert_system_setting(db, "auto_approve_limit_brl", float(payload.auto_approve_limit_brl))
    db.commit()
    return _build_admin_settings_response(db)
