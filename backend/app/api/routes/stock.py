from fastapi import APIRouter, Body, Depends, Query, status
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.api.deps import get_db, require_active_ready_user, require_roles
from app.models.entities import User
from app.models.enums import RoleEnum, StockMovementTypeEnum
from app.schemas.stock import (
    CatalogItemCreate,
    CatalogItemDetailRead,
    CatalogItemRead,
    CatalogItemUpdate,
    StockEntryCreate,
    StockExpiryLossPayload,
    StockLotAdjustPayload,
    StockLotRead,
    StockMovementListResponse,
    StockSummaryRead,
    StockWithdrawPayload,
    StockWithdrawResponse,
)
from app.services.stock_service import (
    adjust_stock_lot,
    create_catalog_item,
    ensure_stock_enabled,
    export_stock_csv,
    get_catalog_item_detail,
    get_stock_summary,
    list_catalog_items,
    list_stock_movements,
    register_lot_expiry_loss,
    register_stock_entry,
    update_catalog_item,
    withdraw_stock_fefo,
)

router = APIRouter(prefix="/stock", tags=["stock"])


def require_stock_enabled(
    _: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> None:
    ensure_stock_enabled(db)


@router.get("/export.csv")
def export_stock_report_csv(
    category_id: int | None = None,
    q: str | None = None,
    only_alerts: bool = False,
    include_inactive: bool = False,
    _: User = Depends(require_roles(RoleEnum.COMPRADOR, RoleEnum.APROVADOR)),
    db: Session = Depends(get_db),
) -> Response:
    ensure_stock_enabled(db)
    csv_content = export_stock_csv(
        db,
        category_id=category_id,
        q=q,
        only_alerts=only_alerts,
        include_inactive=include_inactive,
    )
    return Response(
        content=csv_content.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="estoque_vianney.csv"'},
    )


@router.get(
    "/summary",
    response_model=StockSummaryRead,
    dependencies=[Depends(require_stock_enabled)],
)
def stock_summary(
    db: Session = Depends(get_db),
) -> StockSummaryRead:
    return get_stock_summary(db)


@router.get(
    "/items",
    response_model=list[CatalogItemRead],
    dependencies=[Depends(require_stock_enabled)],
)
def stock_list_items(
    category_id: int | None = None,
    q: str | None = None,
    only_alerts: bool = False,
    include_inactive: bool = False,
    db: Session = Depends(get_db),
) -> list[CatalogItemRead]:
    return list_catalog_items(
        db,
        category_id=category_id,
        q=q,
        only_alerts=only_alerts,
        include_inactive=include_inactive,
    )


@router.post(
    "/items",
    response_model=CatalogItemRead,
    status_code=status.HTTP_201_CREATED,
)
def stock_create_item(
    payload: CatalogItemCreate,
    _: User = Depends(require_roles(RoleEnum.COMPRADOR)),
    db: Session = Depends(get_db),
) -> CatalogItemRead:
    ensure_stock_enabled(db)
    return create_catalog_item(db, payload)


@router.get(
    "/items/{item_id}",
    response_model=CatalogItemDetailRead,
    dependencies=[Depends(require_stock_enabled)],
)
def stock_get_item_detail(
    item_id: int,
    db: Session = Depends(get_db),
) -> CatalogItemDetailRead:
    return get_catalog_item_detail(db, item_id)


@router.patch(
    "/items/{item_id}",
    response_model=CatalogItemRead,
)
def stock_update_item(
    item_id: int,
    payload: CatalogItemUpdate,
    _: User = Depends(require_roles(RoleEnum.COMPRADOR)),
    db: Session = Depends(get_db),
) -> CatalogItemRead:
    ensure_stock_enabled(db)
    return update_catalog_item(db, item_id, payload)


@router.get(
    "/movements",
    response_model=StockMovementListResponse,
    dependencies=[Depends(require_stock_enabled)],
)
def stock_list_movements(
    catalog_item_id: int | None = None,
    movement_type: StockMovementTypeEnum | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
) -> StockMovementListResponse:
    return list_stock_movements(
        db,
        catalog_item_id=catalog_item_id,
        movement_type=movement_type,
        page=page,
        page_size=page_size,
    )


@router.post(
    "/entries",
    response_model=StockLotRead,
    status_code=status.HTTP_201_CREATED,
)
def stock_register_entry(
    payload: StockEntryCreate,
    current_user: User = Depends(require_roles(RoleEnum.COMPRADOR)),
    db: Session = Depends(get_db),
) -> StockLotRead:
    ensure_stock_enabled(db)
    return register_stock_entry(db, current_user, payload)


@router.post(
    "/items/{item_id}/withdraw",
    response_model=StockWithdrawResponse,
)
def stock_withdraw_fefo(
    item_id: int,
    payload: StockWithdrawPayload,
    current_user: User = Depends(require_roles(RoleEnum.COMPRADOR)),
    db: Session = Depends(get_db),
) -> StockWithdrawResponse:
    ensure_stock_enabled(db)
    return withdraw_stock_fefo(db, current_user, item_id, payload)


@router.post(
    "/lots/{lot_id}/expiry-loss",
    response_model=StockLotRead,
)
def stock_register_expiry_loss(
    lot_id: int,
    payload: StockExpiryLossPayload = Body(default_factory=StockExpiryLossPayload),
    current_user: User = Depends(require_roles(RoleEnum.COMPRADOR)),
    db: Session = Depends(get_db),
) -> StockLotRead:
    ensure_stock_enabled(db)
    return register_lot_expiry_loss(db, current_user, lot_id, payload)


@router.post(
    "/lots/{lot_id}/adjust",
    response_model=StockLotRead,
)
def stock_adjust_lot(
    lot_id: int,
    payload: StockLotAdjustPayload,
    current_user: User = Depends(require_roles(RoleEnum.COMPRADOR)),
    db: Session = Depends(get_db),
) -> StockLotRead:
    ensure_stock_enabled(db)
    return adjust_stock_lot(db, current_user, lot_id, payload)
