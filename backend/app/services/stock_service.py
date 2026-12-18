import csv
from datetime import date, timedelta
from decimal import Decimal
import io

from fastapi import HTTPException, status
from sqlalchemy import case, func
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models.entities import (
    CatalogItem,
    Category,
    PurchaseRequest,
    StockLot,
    StockMovement,
    User,
    utcnow,
)
from app.models.enums import StockMovementTypeEnum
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
    StockMovementRead,
    StockSummaryRead,
    StockWithdrawPayload,
    StockWithdrawResponse,
)
from app.services.request_workflow import _format_quantity_pt, _sanitize_csv_cell
from app.services.settings_service import get_all_system_settings

EXPIRING_SOON_DAYS = 30
ZERO = Decimal("0.00")


def ensure_stock_enabled(db: Session) -> None:
    sys_settings = get_all_system_settings(db)
    if not bool(sys_settings.get("enable_stock", True)):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="O módulo de controle de estoque está desativado nas configurações.",
        )


def _today_local() -> date:
    return date.today()


def _format_date_pt(value: date | None) -> str:
    if value is None:
        return ""
    return value.strftime("%d/%m/%Y")


def _quantize_qty(value: Decimal | int | float) -> Decimal:
    return Decimal(str(value)).quantize(Decimal("0.01"))


def _compute_item_metrics(item: CatalogItem, today: date) -> CatalogItemRead:
    soon_limit = today + timedelta(days=EXPIRING_SOON_DAYS)
    total_qty = ZERO
    usable_qty = ZERO
    expired_qty = ZERO
    expiring_soon_qty = ZERO
    next_expiry: date | None = None

    for lot in item.lots:
        qty = _quantize_qty(lot.current_quantity)
        if qty <= ZERO:
            continue
        total_qty += qty
        if lot.expiry_date is not None:
            if next_expiry is None or lot.expiry_date < next_expiry:
                next_expiry = lot.expiry_date
            if lot.expiry_date < today:
                expired_qty += qty
            else:
                usable_qty += qty
                if lot.expiry_date <= soon_limit:
                    expiring_soon_qty += qty
        else:
            usable_qty += qty

    min_qty = _quantize_qty(item.min_stock_quantity) if item.min_stock_quantity is not None else None
    is_below_minimum = min_qty is not None and usable_qty <= min_qty

    return CatalogItemRead(
        id=item.id,
        name=item.name,
        category_id=item.category_id,
        category_name=item.category.name if item.category else "",
        default_unit=item.default_unit,
        tracks_expiry=item.tracks_expiry,
        min_stock_quantity=min_qty,
        is_active=item.is_active,
        total_quantity=total_qty,
        usable_quantity=usable_qty,
        expired_quantity=expired_qty,
        expiring_soon_quantity=expiring_soon_qty,
        next_expiry_date=next_expiry,
        is_below_minimum=is_below_minimum,
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


def _serialize_lot(lot: StockLot, today: date, users_map: dict[int, User] | None = None) -> StockLotRead:
    soon_limit = today + timedelta(days=EXPIRING_SOON_DAYS)
    qty = _quantize_qty(lot.current_quantity)
    is_expired = bool(qty > ZERO and lot.expiry_date is not None and lot.expiry_date < today)
    is_expiring_soon = bool(
        qty > ZERO
        and lot.expiry_date is not None
        and today <= lot.expiry_date <= soon_limit
    )
    creator_name: str | None = None
    if users_map is not None and lot.created_by_id in users_map:
        creator_name = users_map[lot.created_by_id].full_name
    elif hasattr(lot, "created_by") and lot.created_by is not None:
        creator_name = lot.created_by.full_name

    return StockLotRead(
        id=lot.id,
        catalog_item_id=lot.catalog_item_id,
        initial_quantity=_quantize_qty(lot.initial_quantity),
        current_quantity=qty,
        expiry_date=lot.expiry_date,
        source=lot.source,
        request_id=lot.request_id,
        notes=lot.notes,
        created_by_id=lot.created_by_id,
        created_by_name=creator_name,
        is_expired=is_expired,
        is_expiring_soon=is_expiring_soon,
        created_at=lot.created_at,
    )


def _serialize_movement(
    movement: StockMovement,
    *,
    users_map: dict[int, User] | None = None,
    items_map: dict[int, CatalogItem] | None = None,
) -> StockMovementRead:
    actor_name: str | None = None
    if users_map is not None and movement.actor_user_id in users_map:
        actor_name = users_map[movement.actor_user_id].full_name
    elif hasattr(movement, "actor") and movement.actor is not None:
        actor_name = movement.actor.full_name

    item_name: str | None = None
    if items_map is not None and movement.catalog_item_id in items_map:
        item_name = items_map[movement.catalog_item_id].name
    elif hasattr(movement, "catalog_item") and movement.catalog_item is not None:
        item_name = movement.catalog_item.name

    return StockMovementRead(
        id=movement.id,
        catalog_item_id=movement.catalog_item_id,
        catalog_item_name=item_name,
        lot_id=movement.lot_id,
        movement_type=movement.movement_type,
        quantity=_quantize_qty(movement.quantity),
        reason=movement.reason,
        request_id=movement.request_id,
        actor_user_id=movement.actor_user_id,
        actor_name=actor_name,
        created_at=movement.created_at,
    )


def _load_catalog_item(db: Session, item_id: int) -> CatalogItem:
    item = (
        db.query(CatalogItem)
        .options(joinedload(CatalogItem.category), selectinload(CatalogItem.lots))
        .filter(CatalogItem.id == item_id)
        .first()
    )
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Item de estoque não encontrado.",
        )
    return item


def get_stock_summary(db: Session) -> StockSummaryRead:
    today = _today_local()
    soon_limit = today + timedelta(days=EXPIRING_SOON_DAYS)

    active_items = (
        db.query(CatalogItem)
        .options(joinedload(CatalogItem.category), selectinload(CatalogItem.lots))
        .filter(CatalogItem.is_active.is_(True))
        .all()
    )

    total_items = len(active_items)
    below_minimum_count = 0
    expiring_30d_count = 0
    expired_lots_count = 0

    for item in active_items:
        metrics = _compute_item_metrics(item, today)
        if metrics.is_below_minimum:
            below_minimum_count += 1
        for lot in item.lots:
            if _quantize_qty(lot.current_quantity) <= ZERO or lot.expiry_date is None:
                continue
            if lot.expiry_date < today:
                expired_lots_count += 1
            elif lot.expiry_date <= soon_limit:
                expiring_30d_count += 1

    return StockSummaryRead(
        total_items=total_items,
        below_minimum_count=below_minimum_count,
        expiring_30d_count=expiring_30d_count,
        expired_lots_count=expired_lots_count,
    )


def list_catalog_items(
    db: Session,
    *,
    category_id: int | None = None,
    q: str | None = None,
    only_alerts: bool = False,
    include_inactive: bool = False,
) -> list[CatalogItemRead]:
    today = _today_local()
    query = db.query(CatalogItem).options(
        joinedload(CatalogItem.category),
        selectinload(CatalogItem.lots),
    )

    if not include_inactive:
        query = query.filter(CatalogItem.is_active.is_(True))
    if category_id is not None:
        query = query.filter(CatalogItem.category_id == category_id)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        query = query.filter(CatalogItem.name.ilike(pattern))

    rows = query.order_by(func.lower(CatalogItem.name).asc(), CatalogItem.id.asc()).all()
    result: list[CatalogItemRead] = []
    for item in rows:
        item_read = _compute_item_metrics(item, today)
        if only_alerts:
            has_alert = (
                item_read.is_below_minimum
                or item_read.expired_quantity > ZERO
                or item_read.expiring_soon_quantity > ZERO
            )
            if not has_alert:
                continue
        result.append(item_read)

    return result


def get_catalog_item_detail(db: Session, item_id: int) -> CatalogItemDetailRead:
    today = _today_local()
    item = _load_catalog_item(db, item_id)
    metrics = _compute_item_metrics(item, today)

    lots = (
        db.query(StockLot)
        .filter(StockLot.catalog_item_id == item.id)
        .order_by(
            case((StockLot.expiry_date.is_(None), 1), else_=0).asc(),
            StockLot.expiry_date.asc(),
            StockLot.id.asc(),
        )
        .all()
    )

    movements = (
        db.query(StockMovement)
        .filter(StockMovement.catalog_item_id == item.id)
        .order_by(StockMovement.created_at.desc(), StockMovement.id.desc())
        .limit(30)
        .all()
    )

    user_ids = {lot.created_by_id for lot in lots} | {m.actor_user_id for m in movements}
    users_map: dict[int, User] = {}
    if user_ids:
        users = db.query(User).filter(User.id.in_(user_ids)).all()
        users_map = {u.id: u for u in users}

    items_map = {item.id: item}

    return CatalogItemDetailRead(
        **metrics.model_dump(),
        lots=[_serialize_lot(lot, today, users_map=users_map) for lot in lots],
        movements=[
            _serialize_movement(m, users_map=users_map, items_map=items_map)
            for m in movements
        ],
    )


def list_stock_movements(
    db: Session,
    *,
    catalog_item_id: int | None = None,
    movement_type: StockMovementTypeEnum | None = None,
    page: int = 1,
    page_size: int = 20,
) -> StockMovementListResponse:
    safe_page = max(1, page)
    safe_page_size = max(1, min(page_size, 100))

    query = db.query(StockMovement)
    if catalog_item_id is not None:
        query = query.filter(StockMovement.catalog_item_id == catalog_item_id)
    if movement_type is not None:
        query = query.filter(StockMovement.movement_type == movement_type.value)

    total_count = int(query.with_entities(func.count(StockMovement.id)).scalar() or 0)
    rows = (
        query.order_by(StockMovement.created_at.desc(), StockMovement.id.desc())
        .offset((safe_page - 1) * safe_page_size)
        .limit(safe_page_size)
        .all()
    )

    user_ids = {m.actor_user_id for m in rows}
    item_ids = {m.catalog_item_id for m in rows}
    users_map = (
        {u.id: u for u in db.query(User).filter(User.id.in_(user_ids)).all()} if user_ids else {}
    )
    items_map = (
        {i.id: i for i in db.query(CatalogItem).filter(CatalogItem.id.in_(item_ids)).all()}
        if item_ids
        else {}
    )

    return StockMovementListResponse(
        items=[
            _serialize_movement(m, users_map=users_map, items_map=items_map) for m in rows
        ],
        total_count=total_count,
        page=safe_page,
        page_size=safe_page_size,
    )


def create_catalog_item(db: Session, payload: CatalogItemCreate) -> CatalogItemRead:
    category = db.get(Category, payload.category_id)
    if category is None or not category.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Categoria inválida ou inativa.",
        )

    existing = (
        db.query(CatalogItem)
        .filter(func.lower(CatalogItem.name) == payload.name.lower())
        .first()
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Já existe um item de estoque cadastrado com este nome.",
        )

    item = CatalogItem(
        name=payload.name,
        category_id=category.id,
        default_unit=payload.default_unit.value,
        tracks_expiry=payload.tracks_expiry,
        min_stock_quantity=payload.min_stock_quantity,
        is_active=True,
    )
    db.add(item)
    db.commit()
    reloaded = _load_catalog_item(db, item.id)
    return _compute_item_metrics(reloaded, _today_local())


def update_catalog_item(
    db: Session,
    item_id: int,
    payload: CatalogItemUpdate,
) -> CatalogItemRead:
    item = _load_catalog_item(db, item_id)
    fields = payload.model_fields_set

    if "name" in fields and payload.name is not None:
        existing = (
            db.query(CatalogItem)
            .filter(
                func.lower(CatalogItem.name) == payload.name.lower(),
                CatalogItem.id != item.id,
            )
            .first()
        )
        if existing is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Já existe outro item de estoque cadastrado com este nome.",
            )
        item.name = payload.name

    if "category_id" in fields and payload.category_id is not None:
        category = db.get(Category, payload.category_id)
        if category is None or not category.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Categoria inválida ou inativa.",
            )
        item.category_id = category.id

    if "default_unit" in fields and payload.default_unit is not None:
        item.default_unit = payload.default_unit.value

    if "tracks_expiry" in fields and payload.tracks_expiry is not None:
        item.tracks_expiry = payload.tracks_expiry

    if "min_stock_quantity" in fields:
        item.min_stock_quantity = payload.min_stock_quantity

    if "is_active" in fields and payload.is_active is not None:
        item.is_active = payload.is_active

    item.updated_at = utcnow()
    db.commit()
    reloaded = _load_catalog_item(db, item.id)
    return _compute_item_metrics(reloaded, _today_local())


def register_stock_entry(
    db: Session,
    user: User,
    payload: StockEntryCreate,
) -> StockLotRead:
    item = _load_catalog_item(db, payload.catalog_item_id)
    if not item.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Não é possível dar entrada em um item de estoque inativo.",
        )

    if item.tracks_expiry and payload.expiry_date is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Este item controla validade. Informe a data de validade do lote.",
        )

    linked_request: PurchaseRequest | None = None
    if payload.request_id is not None:
        linked_request = db.get(PurchaseRequest, payload.request_id)
        if linked_request is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Pedido de compra informado não foi encontrado.",
            )
        already_registered = (
            db.query(StockLot.id)
            .filter(StockLot.request_id == linked_request.id)
            .first()
        )
        if already_registered is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A entrada no estoque para este pedido já foi registrada.",
            )
        if linked_request.catalog_item_id is None:
            linked_request.catalog_item_id = item.id

    qty = _quantize_qty(payload.quantity)
    lot = StockLot(
        catalog_item_id=item.id,
        initial_quantity=qty,
        current_quantity=qty,
        expiry_date=payload.expiry_date,
        source=payload.source.value,
        request_id=payload.request_id,
        notes=payload.notes,
        created_by_id=user.id,
    )
    db.add(lot)
    db.flush()

    default_reason = (
        f"Entrada referente ao pedido #{payload.request_id}"
        if payload.request_id is not None
        else "Entrada no estoque"
    )
    movement = StockMovement(
        catalog_item_id=item.id,
        lot_id=lot.id,
        movement_type=StockMovementTypeEnum.ENTRADA.value,
        quantity=qty,
        reason=payload.notes or default_reason,
        request_id=payload.request_id,
        actor_user_id=user.id,
    )
    db.add(movement)
    db.commit()
    db.refresh(lot)

    return _serialize_lot(lot, _today_local(), users_map={user.id: user})


def withdraw_stock_fefo(
    db: Session,
    user: User,
    item_id: int,
    payload: StockWithdrawPayload,
) -> StockWithdrawResponse:
    today = _today_local()
    item = _load_catalog_item(db, item_id)

    usable_lots = (
        db.query(StockLot)
        .filter(
            StockLot.catalog_item_id == item.id,
            StockLot.current_quantity > ZERO,
            (StockLot.expiry_date.is_(None)) | (StockLot.expiry_date >= today),
        )
        .order_by(
            case((StockLot.expiry_date.is_(None), 1), else_=0).asc(),
            StockLot.expiry_date.asc(),
            StockLot.id.asc(),
        )
        .all()
    )

    available_usable = sum((_quantize_qty(lot.current_quantity) for lot in usable_lots), ZERO)
    requested_qty = _quantize_qty(payload.quantity)

    if available_usable < requested_qty:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Saldo utilizável insuficiente para retirada. "
                f"Disponível: {_format_quantity_pt(available_usable)} {item.default_unit}."
            ),
        )

    remaining = requested_qty
    created_movements: list[StockMovement] = []
    reason_text = payload.reason or "Retirada do estoque (FEFO)"

    for lot in usable_lots:
        if remaining <= ZERO:
            break
        lot_qty = _quantize_qty(lot.current_quantity)
        take = min(lot_qty, remaining)
        lot.current_quantity = _quantize_qty(lot_qty - take)
        remaining = _quantize_qty(remaining - take)

        movement = StockMovement(
            catalog_item_id=item.id,
            lot_id=lot.id,
            movement_type=StockMovementTypeEnum.SAIDA.value,
            quantity=take,
            reason=reason_text,
            request_id=None,
            actor_user_id=user.id,
        )
        db.add(movement)
        created_movements.append(movement)

    db.commit()
    for mv in created_movements:
        db.refresh(mv)

    reloaded = _load_catalog_item(db, item.id)
    users_map = {user.id: user}
    items_map = {reloaded.id: reloaded}

    return StockWithdrawResponse(
        catalog_item=_compute_item_metrics(reloaded, today),
        withdrawn_quantity=requested_qty,
        movements=[
            _serialize_movement(mv, users_map=users_map, items_map=items_map)
            for mv in created_movements
        ],
    )


def register_lot_expiry_loss(
    db: Session,
    user: User,
    lot_id: int,
    payload: StockExpiryLossPayload,
) -> StockLotRead:
    lot = db.get(StockLot, lot_id)
    if lot is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Lote de estoque não encontrado.",
        )

    current_qty = _quantize_qty(lot.current_quantity)
    if current_qty <= ZERO:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Este lote não possui saldo disponível para registrar perda.",
        )

    loss_qty = current_qty if payload.quantity is None else _quantize_qty(payload.quantity)
    if loss_qty > current_qty:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"A quantidade informada excede o saldo do lote "
                f"({_format_quantity_pt(current_qty)})."
            ),
        )

    lot.current_quantity = _quantize_qty(current_qty - loss_qty)
    movement = StockMovement(
        catalog_item_id=lot.catalog_item_id,
        lot_id=lot.id,
        movement_type=StockMovementTypeEnum.PERDA_VENCIMENTO.value,
        quantity=loss_qty,
        reason=payload.reason or "Perda por vencimento",
        request_id=None,
        actor_user_id=user.id,
    )
    db.add(movement)
    db.commit()
    db.refresh(lot)

    creator = db.get(User, lot.created_by_id)
    users_map = {creator.id: creator} if creator is not None else {}
    return _serialize_lot(lot, _today_local(), users_map=users_map)


def adjust_stock_lot(
    db: Session,
    user: User,
    lot_id: int,
    payload: StockLotAdjustPayload,
) -> StockLotRead:
    lot = db.get(StockLot, lot_id)
    if lot is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Lote de estoque não encontrado.",
        )

    old_qty = _quantize_qty(lot.current_quantity)
    new_qty = _quantize_qty(payload.new_quantity)
    delta = abs(new_qty - old_qty)

    lot.current_quantity = new_qty
    movement = StockMovement(
        catalog_item_id=lot.catalog_item_id,
        lot_id=lot.id,
        movement_type=StockMovementTypeEnum.AJUSTE.value,
        quantity=delta,
        reason=(
            f"Ajuste manual ({_format_quantity_pt(old_qty)} -> "
            f"{_format_quantity_pt(new_qty)}): {payload.reason}"
        ),
        request_id=None,
        actor_user_id=user.id,
    )
    db.add(movement)
    db.commit()
    db.refresh(lot)

    creator = db.get(User, lot.created_by_id)
    users_map = {creator.id: creator} if creator is not None else {}
    return _serialize_lot(lot, _today_local(), users_map=users_map)


def export_stock_csv(
    db: Session,
    *,
    category_id: int | None = None,
    q: str | None = None,
    only_alerts: bool = False,
    include_inactive: bool = False,
) -> str:
    items = list_catalog_items(
        db,
        category_id=category_id,
        q=q,
        only_alerts=only_alerts,
        include_inactive=include_inactive,
    )

    buffer = io.StringIO()
    buffer.write("\ufeff")
    writer = csv.writer(buffer, delimiter=";", lineterminator="\r\n")
    writer.writerow(
        [
            "ID",
            "Item",
            "Categoria",
            "Unidade",
            "Controla Validade",
            "Ativo",
            "Saldo Total",
            "Saldo Utilizável",
            "Saldo Vencido",
            "Vencendo em 30 dias",
            "Estoque Mínimo",
            "Abaixo do Mínimo",
            "Próxima Validade",
        ]
    )

    for item in items:
        writer.writerow(
            [
                item.id,
                _sanitize_csv_cell(item.name),
                _sanitize_csv_cell(item.category_name),
                item.default_unit.value,
                "Sim" if item.tracks_expiry else "Não",
                "Sim" if item.is_active else "Não",
                _format_quantity_pt(item.total_quantity),
                _format_quantity_pt(item.usable_quantity),
                _format_quantity_pt(item.expired_quantity),
                _format_quantity_pt(item.expiring_soon_quantity),
                _format_quantity_pt(item.min_stock_quantity)
                if item.min_stock_quantity is not None
                else "",
                "Sim" if item.is_below_minimum else "Não",
                _format_date_pt(item.next_expiry_date),
            ]
        )

    return buffer.getvalue()
