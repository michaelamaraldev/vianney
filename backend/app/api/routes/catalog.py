from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_db, require_active_ready_user
from app.models.entities import Category, Department, User
from app.schemas.catalog import CategoryRead, DepartmentRead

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
