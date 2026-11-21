from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_db, require_active_ready_user, require_roles
from app.models.entities import Category, Department, User
from app.models.enums import RoleEnum
from app.schemas.catalog import CategoryRead, DepartmentRead
from app.services.settings_service import get_all_system_settings

router = APIRouter(tags=["catalog"])


@router.get("/categories", response_model=list[CategoryRead])
def list_active_categories(
    _current_user: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> list[Category]:
    return (
        db.query(Category)
        .filter(Category.is_active.is_(True))
        .order_by(Category.sort_order.asc(), Category.name.asc())
        .all()
    )


@router.get("/departments", response_model=list[DepartmentRead])
def list_active_departments(
    _current_user: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> list[Department]:
    return (
        db.query(Department)
        .filter(Department.is_active.is_(True))
        .order_by(Department.name.asc())
        .all()
    )


@router.get("/admin/settings")
def read_admin_settings(
    _admin_user: User = Depends(require_roles(RoleEnum.ADMIN)),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return get_all_system_settings(db)
