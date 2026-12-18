import csv
from datetime import UTC, date, datetime
from decimal import Decimal, InvalidOperation
import io

from fastapi import HTTPException, status
from sqlalchemy import case, false, func, or_
from sqlalchemy.orm import Query, Session, joinedload, selectinload

from app.models.entities import (
    CatalogItem,
    Category,
    Department,
    PurchaseRequest,
    RequestApproval,
    RequestQuote,
    RequestTimeline,
    StockLot,
    StockMovement,
    User,
    utcnow,
)
from app.models.enums import (
    ApprovalDecisionEnum,
    ApprovalFlowModeEnum,
    QuoteTypeEnum,
    RequestStatusEnum,
    RequireQuoteModeEnum,
    RoleEnum,
    TimelineEventTypeEnum,
    UrgencyEnum,
)
from app.schemas.requests import (
    ApproveRequestPayload,
    CancelRequestPayload,
    ConfirmReceiptPayload,
    DeliverRequestPayload,
    PurchaseCompletePayload,
    PurchaseRequestCreate,
    PurchaseRequestDetailRead,
    PurchaseRequestListResponse,
    PurchaseRequestSummaryRead,
    PurchaseRequestUpdate,
    RejectRequestPayload,
    RequestCommentPayload,
    RequestQuoteRead,
    validate_safe_http_url,
)
from app.services.settings_service import get_all_system_settings
from app.services.storage import StoredFileInfo

PRIVILEGED_VIEW_ROLES = {
    RoleEnum.APROVADOR.value,
    RoleEnum.COORDENACAO.value,
    RoleEnum.FINANCEIRO.value,
    RoleEnum.COMPRADOR.value,
    RoleEnum.ADMIN.value,
}
FIRST_STEP_APPROVER_ROLES = {
    RoleEnum.APROVADOR.value,
    RoleEnum.COORDENACAO.value,
    RoleEnum.ADMIN.value,
}
FINANCE_APPROVER_ROLES = {
    RoleEnum.FINANCEIRO.value,
    RoleEnum.ADMIN.value,
}
BUYER_ROLES = {
    RoleEnum.COMPRADOR.value,
    RoleEnum.ADMIN.value,
}
PRIVILEGED_CANCEL_ROLES = {
    RoleEnum.APROVADOR.value,
    RoleEnum.COORDENACAO.value,
    RoleEnum.FINANCEIRO.value,
    RoleEnum.COMPRADOR.value,
    RoleEnum.ADMIN.value,
}
VALID_SCOPES = {"mine", "to_approve", "to_buy", "all"}

STATUS_LABELS_PT: dict[str, str] = {
    RequestStatusEnum.AGUARDANDO_APROVACAO.value: "Aguardando Aprovação",
    RequestStatusEnum.AGUARDANDO_FINANCEIRO.value: "Aguardando Financeiro",
    RequestStatusEnum.APROVADO.value: "Aprovado",
    RequestStatusEnum.REJEITADO.value: "Rejeitado",
    RequestStatusEnum.COMPRADO.value: "Comprado",
    RequestStatusEnum.ENTREGUE_AGUARDANDO_CONFIRMACAO.value: "Entregue (Aguardando Confirmação)",
    RequestStatusEnum.CONCLUIDO.value: "Concluído",
    RequestStatusEnum.CANCELADO.value: "Cancelado",
}


def _user_role_set(user: User) -> set[str]:
    return set(user.roles)


def _is_only_requester(user: User) -> bool:
    return not _user_role_set(user).intersection(PRIVILEGED_VIEW_ROLES)


def _format_brl_number(value: Decimal | None) -> str:
    if value is None:
        return ""
    return f"{Decimal(value):.2f}".replace(".", ",")


def _format_quantity_pt(value: Decimal) -> str:
    dec = Decimal(value)
    if dec == dec.to_integral_value():
        return str(int(dec))
    return f"{dec.normalize():f}".replace(".", ",")


def _format_datetime_pt(value: datetime | None) -> str:
    if value is None:
        return ""
    return value.strftime("%d/%m/%Y %H:%M")


CSV_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _sanitize_csv_cell(value: str | None) -> str:
    """Neutraliza CSV/Formula Injection prefixando apóstrofo em células textuais perigosas."""
    if not value:
        return ""
    if value[0] in CSV_FORMULA_PREFIXES:
        return f"'{value}"
    return value


def _normalize_enum_str(value: RequestStatusEnum | UrgencyEnum | QuoteTypeEnum | str | None) -> str | None:
    if value is None:
        return None
    if hasattr(value, "value"):
        return str(value.value)
    cleaned = str(value).strip()
    return cleaned if cleaned else None


def _parse_decimal_setting(raw_value: object, default: Decimal = Decimal("0")) -> Decimal:
    if raw_value is None:
        return default
    try:
        return Decimal(str(raw_value))
    except (InvalidOperation, ValueError):
        return default


def _add_timeline_event(
    db: Session,
    *,
    request_id: int,
    actor_user_id: int,
    event_type: TimelineEventTypeEnum,
    message: str,
    from_status: str | None = None,
    to_status: str | None = None,
) -> RequestTimeline:
    event = RequestTimeline(
        request_id=request_id,
        actor_user_id=actor_user_id,
        event_type=event_type.value,
        from_status=from_status,
        to_status=to_status,
        message=message,
    )
    db.add(event)
    return event


def _load_request_for_detail(db: Session, request_id: int) -> PurchaseRequest:
    req = (
        db.query(PurchaseRequest)
        .options(
            joinedload(PurchaseRequest.requester),
            joinedload(PurchaseRequest.category),
            joinedload(PurchaseRequest.department),
            selectinload(PurchaseRequest.quotes),
            selectinload(PurchaseRequest.approvals),
            selectinload(PurchaseRequest.timeline_events),
        )
        .filter(PurchaseRequest.id == request_id)
        .first()
    )
    if req is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Pedido de compra não encontrado.",
        )
    return req


def _hydrate_request_detail(db: Session, req: PurchaseRequest) -> PurchaseRequest:
    req.quotes.sort(key=lambda item: (item.created_at, item.id))
    req.approvals.sort(key=lambda item: (item.decided_at, item.id))
    req.timeline_events.sort(key=lambda item: (item.created_at, item.id))

    user_ids: set[int] = set()
    for uid in (req.assigned_buyer_id, req.purchased_by_id, req.received_confirmed_by_id):
        if uid is not None:
            user_ids.add(uid)
    for quote in req.quotes:
        user_ids.add(quote.uploaded_by_id)
    for approval in req.approvals:
        user_ids.add(approval.decided_by_id)
    for event in req.timeline_events:
        user_ids.add(event.actor_user_id)

    users_map: dict[int, User] = {}
    if user_ids:
        users = db.query(User).filter(User.id.in_(user_ids)).all()
        users_map = {u.id: u for u in users}

    req.quotes_count = len(req.quotes)
    req.assigned_buyer = users_map.get(req.assigned_buyer_id) if req.assigned_buyer_id else None
    req.purchased_by = users_map.get(req.purchased_by_id) if req.purchased_by_id else None
    req.received_confirmed_by = (
        users_map.get(req.received_confirmed_by_id) if req.received_confirmed_by_id else None
    )

    for quote in req.quotes:
        quote.uploaded_by = users_map.get(quote.uploaded_by_id)
        quote.has_file = bool(quote.file_storage_key)
    for approval in req.approvals:
        approval.decided_by = users_map.get(approval.decided_by_id)
    for event in req.timeline_events:
        event.actor_user = users_map.get(event.actor_user_id)

    req.stock_entry_registered = (
        db.query(StockLot.id).filter(StockLot.request_id == req.id).first() is not None
    )

    return req


def serialize_request_summary(req: PurchaseRequest) -> PurchaseRequestSummaryRead:
    if not hasattr(req, "quotes_count"):
        req.quotes_count = len(req.quotes)
    return PurchaseRequestSummaryRead.model_validate(req)


def serialize_request_detail(db: Session, req: PurchaseRequest) -> PurchaseRequestDetailRead:
    _hydrate_request_detail(db, req)
    return PurchaseRequestDetailRead.model_validate(req)


def serialize_quote(db: Session, quote: RequestQuote) -> RequestQuoteRead:
    if not hasattr(quote, "uploaded_by"):
        quote.uploaded_by = db.get(User, quote.uploaded_by_id)
    quote.has_file = bool(quote.file_storage_key)
    return RequestQuoteRead.model_validate(quote)


def _build_filtered_requests_query(
    db: Session,
    user: User,
    *,
    scope: str = "mine",
    status_filter: RequestStatusEnum | str | None = None,
    exclude_inactive: bool = False,
    category_id: int | None = None,
    department_id: int | None = None,
    urgency: UrgencyEnum | str | None = None,
    date_from: date | datetime | None = None,
    date_to: date | datetime | None = None,
    q: str | None = None,
) -> Query[PurchaseRequest]:
    normalized_scope = (scope or "mine").strip().lower()
    if normalized_scope not in VALID_SCOPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Escopo inválido. Use: mine, to_approve, to_buy ou all.",
        )

    query = db.query(PurchaseRequest)
    user_roles = _user_role_set(user)
    only_requester = _is_only_requester(user)

    if only_requester:
        query = query.filter(PurchaseRequest.requester_id == user.id)

    normalized_status = _normalize_enum_str(status_filter)

    if normalized_scope == "mine":
        query = query.filter(PurchaseRequest.requester_id == user.id)
        if normalized_status:
            query = query.filter(PurchaseRequest.status == normalized_status)
        elif exclude_inactive:
            query = query.filter(
                PurchaseRequest.status.notin_(
                    [RequestStatusEnum.CANCELADO.value, RequestStatusEnum.REJEITADO.value]
                )
            )
    elif normalized_scope == "to_approve":
        allowed_statuses: set[str] = set()
        if RoleEnum.ADMIN.value in user_roles:
            allowed_statuses = {
                RequestStatusEnum.AGUARDANDO_APROVACAO.value,
                RequestStatusEnum.AGUARDANDO_FINANCEIRO.value,
            }
        else:
            if user_roles.intersection({RoleEnum.APROVADOR.value, RoleEnum.COORDENACAO.value}):
                allowed_statuses.add(RequestStatusEnum.AGUARDANDO_APROVACAO.value)
            if RoleEnum.FINANCEIRO.value in user_roles:
                allowed_statuses.add(RequestStatusEnum.AGUARDANDO_FINANCEIRO.value)

        if normalized_status:
            allowed_statuses = allowed_statuses.intersection({normalized_status})

        if not allowed_statuses:
            query = query.filter(false())
        else:
            query = query.filter(PurchaseRequest.status.in_(sorted(allowed_statuses)))
    elif normalized_scope == "to_buy":
        buyer_queue_statuses = {
            RequestStatusEnum.APROVADO.value,
            RequestStatusEnum.COMPRADO.value,
            RequestStatusEnum.ENTREGUE_AGUARDANDO_CONFIRMACAO.value,
        }
        if normalized_status:
            if normalized_status in buyer_queue_statuses:
                query = query.filter(PurchaseRequest.status == normalized_status)
            else:
                query = query.filter(false())
        else:
            query = query.filter(PurchaseRequest.status == RequestStatusEnum.APROVADO.value)
    else:  # scope == "all"
        if normalized_status:
            query = query.filter(PurchaseRequest.status == normalized_status)
        elif exclude_inactive:
            query = query.filter(
                PurchaseRequest.status.notin_(
                    [RequestStatusEnum.CANCELADO.value, RequestStatusEnum.REJEITADO.value]
                )
            )

    if category_id is not None:
        query = query.filter(PurchaseRequest.category_id == category_id)
    if department_id is not None:
        query = query.filter(PurchaseRequest.department_id == department_id)

    normalized_urgency = _normalize_enum_str(urgency)
    if normalized_urgency:
        query = query.filter(PurchaseRequest.urgency == normalized_urgency)

    if date_from is not None:
        if isinstance(date_from, datetime):
            start_dt = date_from if date_from.tzinfo else date_from.replace(tzinfo=UTC)
        else:
            start_dt = datetime(date_from.year, date_from.month, date_from.day, 0, 0, 0, tzinfo=UTC)
        query = query.filter(PurchaseRequest.created_at >= start_dt)

    if date_to is not None:
        if isinstance(date_to, datetime):
            end_dt = date_to if date_to.tzinfo else date_to.replace(tzinfo=UTC)
        else:
            end_dt = datetime(
                date_to.year, date_to.month, date_to.day, 23, 59, 59, 999999, tzinfo=UTC
            )
        query = query.filter(PurchaseRequest.created_at <= end_dt)

    if q and q.strip():
        cleaned_q = q.strip()
        pattern = f"%{cleaned_q}%"
        search_filters = [
            PurchaseRequest.item_name.ilike(pattern),
            PurchaseRequest.item_details.ilike(pattern),
            PurchaseRequest.supplier_name.ilike(pattern),
        ]
        if cleaned_q.isdigit():
            search_filters.append(PurchaseRequest.id == int(cleaned_q))
        query = query.filter(or_(*search_filters))

    return query


def _apply_scope_ordering(query: Query[PurchaseRequest], scope: str) -> Query[PurchaseRequest]:
    normalized_scope = (scope or "mine").strip().lower()
    if normalized_scope in {"to_approve", "to_buy"}:
        urgency_priority = case(
            (PurchaseRequest.urgency == UrgencyEnum.URGENTE.value, 0),
            else_=1,
        )
        return query.order_by(
            urgency_priority.asc(),
            PurchaseRequest.created_at.asc(),
            PurchaseRequest.id.asc(),
        )
    return query.order_by(
        PurchaseRequest.created_at.desc(),
        PurchaseRequest.id.desc(),
    )


def create_purchase_request(
    db: Session,
    user: User,
    payload: PurchaseRequestCreate,
) -> PurchaseRequest:
    sys_settings = get_all_system_settings(db)

    category = db.get(Category, payload.category_id)
    if category is None or not category.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Categoria inválida ou inativa.",
        )

    department_id = payload.department_id
    if department_id is not None:
        department = db.get(Department, department_id)
        if department is None or not department.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Departamento inválido ou inativo.",
            )
    elif bool(sys_settings.get("enable_departments", False)) and user.department_id is not None:
        user_dept = db.get(Department, user.department_id)
        if user_dept is not None and user_dept.is_active:
            department_id = user_dept.id

    catalog_item_id = payload.catalog_item_id
    if catalog_item_id is not None:
        catalog_item = db.get(CatalogItem, catalog_item_id)
        if catalog_item is None or not catalog_item.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Item de estoque inválido ou inativo.",
            )

    require_quote_mode = str(
        sys_settings.get("require_quote_on_create", RequireQuoteModeEnum.NONE.value)
    )
    if require_quote_mode in {
        RequireQuoteModeEnum.VALUE_ONLY.value,
        RequireQuoteModeEnum.VALUE_OR_FILE.value,
        RequireQuoteModeEnum.VALUE_AND_FILE.value,
    } and payload.estimated_total_brl is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Informe o valor estimado (orçamento) para enviar este pedido.",
        )

    req = PurchaseRequest(
        requester_id=user.id,
        category_id=category.id,
        department_id=department_id,
        catalog_item_id=catalog_item_id,
        item_name=payload.item_name,
        item_details=payload.item_details,
        quantity=payload.quantity,
        unit=payload.unit.value,
        suggestion_url=payload.suggestion_url,
        urgency=payload.urgency.value,
        urgency_reason=payload.urgency_reason,
        status=RequestStatusEnum.AGUARDANDO_APROVACAO.value,
        estimated_total_brl=payload.estimated_total_brl,
        supplier_name=payload.supplier_name,
    )
    db.add(req)
    db.flush()

    _add_timeline_event(
        db,
        request_id=req.id,
        actor_user_id=user.id,
        event_type=TimelineEventTypeEnum.CREATED,
        from_status=None,
        to_status=req.status,
        message=f"{user.full_name} criou o pedido #{req.id} ({req.item_name}).",
    )

    if payload.estimated_total_brl is not None:
        initial_quote = RequestQuote(
            request_id=req.id,
            uploaded_by_id=user.id,
            quote_type=QuoteTypeEnum.ESTIMATIVA_SOLICITANTE.value,
            amount_brl=payload.estimated_total_brl,
            supplier_name=payload.supplier_name,
            supplier_url=payload.suggestion_url,
            notes="Estimativa informada na abertura do pedido.",
        )
        db.add(initial_quote)

    auto_approve_limit = _parse_decimal_setting(
        sys_settings.get("auto_approve_limit_brl"), default=Decimal("0")
    )
    if (
        auto_approve_limit > Decimal("0")
        and payload.estimated_total_brl is not None
        and payload.estimated_total_brl <= auto_approve_limit
    ):
        prev_status = req.status
        req.status = RequestStatusEnum.APROVADO.value
        _add_timeline_event(
            db,
            request_id=req.id,
            actor_user_id=user.id,
            event_type=TimelineEventTypeEnum.APPROVED,
            from_status=prev_status,
            to_status=req.status,
            message=(
                f"Aprovação automática aplicada (valor estimado R$ "
                f"{_format_brl_number(payload.estimated_total_brl)} dentro do limite de R$ "
                f"{_format_brl_number(auto_approve_limit)})."
            ),
        )

    db.commit()
    reloaded = _load_request_for_detail(db, req.id)
    return _hydrate_request_detail(db, reloaded)


def list_purchase_requests(
    db: Session,
    user: User,
    *,
    scope: str = "mine",
    status_filter: RequestStatusEnum | str | None = None,
    exclude_inactive: bool = False,
    category_id: int | None = None,
    department_id: int | None = None,
    urgency: UrgencyEnum | str | None = None,
    date_from: date | datetime | None = None,
    date_to: date | datetime | None = None,
    q: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> PurchaseRequestListResponse:
    safe_page = max(1, page)
    safe_page_size = max(1, min(page_size, 200))

    base_query = _build_filtered_requests_query(
        db,
        user,
        scope=scope,
        status_filter=status_filter,
        exclude_inactive=exclude_inactive,
        category_id=category_id,
        department_id=department_id,
        urgency=urgency,
        date_from=date_from,
        date_to=date_to,
        q=q,
    )

    agg_row = (
        base_query.with_entities(
            func.count(PurchaseRequest.id),
            func.coalesce(func.sum(PurchaseRequest.estimated_total_brl), 0),
            func.coalesce(func.sum(PurchaseRequest.paid_total_brl), 0),
        )
        .one()
    )
    total_count = int(agg_row[0] or 0)
    total_estimated_brl = Decimal(str(agg_row[1] or 0)).quantize(Decimal("0.01"))
    total_paid_brl = Decimal(str(agg_row[2] or 0)).quantize(Decimal("0.01"))

    ordered_query = _apply_scope_ordering(
        base_query.options(
            joinedload(PurchaseRequest.requester),
            joinedload(PurchaseRequest.category),
            joinedload(PurchaseRequest.department),
            selectinload(PurchaseRequest.quotes),
        ),
        scope=scope,
    )

    rows = (
        ordered_query.offset((safe_page - 1) * safe_page_size)
        .limit(safe_page_size)
        .all()
    )

    items: list[PurchaseRequestSummaryRead] = []
    for row in rows:
        row.quotes_count = len(row.quotes)
        items.append(PurchaseRequestSummaryRead.model_validate(row))

    return PurchaseRequestListResponse(
        items=items,
        total_count=total_count,
        total_estimated_brl=total_estimated_brl,
        total_paid_brl=total_paid_brl,
        page=safe_page,
        page_size=safe_page_size,
    )


def get_purchase_request_detail(
    db: Session,
    user: User,
    request_id: int,
) -> PurchaseRequest:
    req = _load_request_for_detail(db, request_id)
    if _is_only_requester(user) and req.requester_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Você não tem permissão para visualizar este pedido.",
        )
    return _hydrate_request_detail(db, req)


def add_quote_to_request(
    db: Session,
    user: User,
    request_id: int,
    *,
    quote_type: QuoteTypeEnum | str,
    amount_brl: Decimal | None = None,
    supplier_name: str | None = None,
    supplier_url: str | None = None,
    notes: str | None = None,
    stored_file: StoredFileInfo | None = None,
) -> RequestQuote:
    req = _load_request_for_detail(db, request_id)
    if _is_only_requester(user):
        if req.requester_id != user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Você não tem permissão para adicionar orçamento a este pedido.",
            )
        if req.status not in {
            RequestStatusEnum.AGUARDANDO_APROVACAO.value,
            RequestStatusEnum.AGUARDANDO_FINANCEIRO.value,
        }:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="O solicitante só pode anexar orçamento enquanto o pedido aguarda aprovação.",
            )

    if req.status in {RequestStatusEnum.REJEITADO.value, RequestStatusEnum.CANCELADO.value}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Não é possível adicionar orçamento a um pedido rejeitado ou cancelado.",
        )

    try:
        resolved_quote_type = (
            quote_type if isinstance(quote_type, QuoteTypeEnum) else QuoteTypeEnum(str(quote_type))
        )
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tipo de orçamento inválido.",
        )

    if amount_brl is not None and amount_brl < Decimal("0"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="O valor do orçamento não pode ser negativo.",
        )

    clean_supplier = supplier_name.strip() if supplier_name and supplier_name.strip() else None
    try:
        clean_url = validate_safe_http_url(supplier_url)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        )
    clean_notes = notes.strip() if notes and notes.strip() else None

    if amount_brl is None and stored_file is None and clean_url is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Informe ao menos o valor, um link ou um arquivo de orçamento.",
        )

    quote = RequestQuote(
        request_id=req.id,
        uploaded_by_id=user.id,
        quote_type=resolved_quote_type.value,
        amount_brl=amount_brl,
        supplier_name=clean_supplier,
        supplier_url=clean_url,
        file_storage_key=stored_file.storage_key if stored_file else None,
        file_original_name=stored_file.original_name if stored_file else None,
        file_mime_type=stored_file.mime_type if stored_file else None,
        file_size_bytes=stored_file.size_bytes if stored_file else None,
        notes=clean_notes,
    )
    db.add(quote)

    not_yet_purchased = req.status not in {
        RequestStatusEnum.COMPRADO.value,
        RequestStatusEnum.ENTREGUE_AGUARDANDO_CONFIRMACAO.value,
        RequestStatusEnum.CONCLUIDO.value,
    }
    if amount_brl is not None and not_yet_purchased:
        req.estimated_total_brl = amount_brl
    if clean_supplier and not_yet_purchased and not req.supplier_name:
        req.supplier_name = clean_supplier

    parts = [f"{user.full_name} adicionou um orçamento/anexo"]
    if amount_brl is not None:
        parts.append(f"no valor de R$ {_format_brl_number(amount_brl)}")
    if clean_supplier:
        parts.append(f"({clean_supplier})")
    if stored_file is not None:
        parts.append(f"[arquivo: {stored_file.original_name}]")
    timeline_msg = " ".join(parts) + "."

    _add_timeline_event(
        db,
        request_id=req.id,
        actor_user_id=user.id,
        event_type=TimelineEventTypeEnum.QUOTE_ADDED,
        from_status=req.status,
        to_status=req.status,
        message=timeline_msg,
    )

    db.commit()
    db.refresh(quote)
    quote.uploaded_by = user
    quote.has_file = bool(quote.file_storage_key)
    return quote


def approve_purchase_request(
    db: Session,
    user: User,
    request_id: int,
    payload: ApproveRequestPayload,
) -> PurchaseRequest:
    req = _load_request_for_detail(db, request_id)
    sys_settings = get_all_system_settings(db)
    flow_mode = str(sys_settings.get("approval_flow_mode", ApprovalFlowModeEnum.SINGLE.value))
    user_roles = _user_role_set(user)

    prev_status = req.status
    notes = payload.notes

    if flow_mode == ApprovalFlowModeEnum.TWO_STEP_COORD_FIN.value:
        if req.status == RequestStatusEnum.AGUARDANDO_APROVACAO.value:
            if not user_roles.intersection(FIRST_STEP_APPROVER_ROLES):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Apenas Coordenação, Aprovador ou Admin podem aprovar a 1ª etapa.",
                )
            step_order = 1
            required_role = RoleEnum.COORDENACAO.value
            next_status = RequestStatusEnum.AGUARDANDO_FINANCEIRO.value
            base_msg = f"{user.full_name} aprovou a 1ª etapa (Coordenação) e encaminhou ao Financeiro."
        elif req.status == RequestStatusEnum.AGUARDANDO_FINANCEIRO.value:
            if not user_roles.intersection(FINANCE_APPROVER_ROLES):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Apenas Financeiro ou Admin podem aprovar a 2ª etapa.",
                )
            step_order = 2
            required_role = RoleEnum.FINANCEIRO.value
            next_status = RequestStatusEnum.APROVADO.value
            base_msg = f"{user.full_name} aprovou a 2ª etapa (Financeiro). Pedido liberado para compra."
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Este pedido não está aguardando aprovação.",
            )
    else:
        if req.status == RequestStatusEnum.AGUARDANDO_APROVACAO.value:
            if not user_roles.intersection(FIRST_STEP_APPROVER_ROLES):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Você não tem permissão para aprovar este pedido.",
                )
            step_order = 1
            required_role = RoleEnum.APROVADOR.value
            next_status = RequestStatusEnum.APROVADO.value
            base_msg = f"{user.full_name} aprovou o pedido."
        elif req.status == RequestStatusEnum.AGUARDANDO_FINANCEIRO.value:
            if not user_roles.intersection(FINANCE_APPROVER_ROLES | FIRST_STEP_APPROVER_ROLES):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Você não tem permissão para aprovar este pedido.",
                )
            step_order = 2
            required_role = RoleEnum.FINANCEIRO.value
            next_status = RequestStatusEnum.APROVADO.value
            base_msg = f"{user.full_name} aprovou o pedido."
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Este pedido não está aguardando aprovação.",
            )

    req.status = next_status
    approval = RequestApproval(
        request_id=req.id,
        step_order=step_order,
        required_role=required_role,
        decision=ApprovalDecisionEnum.APPROVED.value,
        reason=notes,
        decided_by_id=user.id,
    )
    db.add(approval)

    timeline_msg = f"{base_msg} Observação: {notes}" if notes else base_msg
    _add_timeline_event(
        db,
        request_id=req.id,
        actor_user_id=user.id,
        event_type=TimelineEventTypeEnum.APPROVED,
        from_status=prev_status,
        to_status=next_status,
        message=timeline_msg,
    )

    db.commit()
    reloaded = _load_request_for_detail(db, req.id)
    return _hydrate_request_detail(db, reloaded)


def reject_purchase_request(
    db: Session,
    user: User,
    request_id: int,
    payload: RejectRequestPayload,
) -> PurchaseRequest:
    req = _load_request_for_detail(db, request_id)
    user_roles = _user_role_set(user)

    reason = payload.reason.strip()
    if len(reason) < 3:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Informe o motivo da rejeição com pelo menos 3 caracteres.",
        )

    prev_status = req.status
    if req.status == RequestStatusEnum.AGUARDANDO_APROVACAO.value:
        if not user_roles.intersection(FIRST_STEP_APPROVER_ROLES):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Você não tem permissão para rejeitar este pedido.",
            )
        step_order = 1
        required_role = RoleEnum.APROVADOR.value
    elif req.status == RequestStatusEnum.AGUARDANDO_FINANCEIRO.value:
        if not user_roles.intersection(FINANCE_APPROVER_ROLES):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Apenas Financeiro ou Admin podem rejeitar nesta etapa.",
            )
        step_order = 2
        required_role = RoleEnum.FINANCEIRO.value
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Apenas pedidos aguardando aprovação podem ser rejeitados.",
        )

    req.status = RequestStatusEnum.REJEITADO.value
    req.cancellation_or_rejection_reason = reason

    approval = RequestApproval(
        request_id=req.id,
        step_order=step_order,
        required_role=required_role,
        decision=ApprovalDecisionEnum.REJECTED.value,
        reason=reason,
        decided_by_id=user.id,
    )
    db.add(approval)

    _add_timeline_event(
        db,
        request_id=req.id,
        actor_user_id=user.id,
        event_type=TimelineEventTypeEnum.REJECTED,
        from_status=prev_status,
        to_status=req.status,
        message=f"{user.full_name} rejeitou o pedido. Motivo: {reason}",
    )

    db.commit()
    reloaded = _load_request_for_detail(db, req.id)
    return _hydrate_request_detail(db, reloaded)


def mark_request_purchased(
    db: Session,
    user: User,
    request_id: int,
    payload: PurchaseCompletePayload,
) -> PurchaseRequest:
    req = _load_request_for_detail(db, request_id)
    if not _user_role_set(user).intersection(BUYER_ROLES):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas Comprador ou Admin podem registrar a compra.",
        )

    if req.status != RequestStatusEnum.APROVADO.value:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Apenas pedidos aprovados podem ser marcados como comprados.",
        )

    prev_status = req.status
    if payload.paid_total_brl is not None:
        req.paid_total_brl = payload.paid_total_brl
    if payload.supplier_name is not None:
        req.supplier_name = payload.supplier_name
    req.purchased_by_id = user.id
    if req.assigned_buyer_id is None:
        req.assigned_buyer_id = user.id
    req.purchased_at = utcnow()
    req.status = RequestStatusEnum.COMPRADO.value

    parts = [f"{user.full_name} registrou a compra"]
    if req.paid_total_brl is not None:
        parts.append(f"por R$ {_format_brl_number(req.paid_total_brl)}")
    if req.supplier_name:
        parts.append(f"({req.supplier_name})")
    msg = " ".join(parts) + "."
    if payload.notes:
        msg += f" Observação: {payload.notes}"

    _add_timeline_event(
        db,
        request_id=req.id,
        actor_user_id=user.id,
        event_type=TimelineEventTypeEnum.PURCHASED,
        from_status=prev_status,
        to_status=req.status,
        message=msg,
    )

    db.commit()
    reloaded = _load_request_for_detail(db, req.id)
    return _hydrate_request_detail(db, reloaded)


def mark_request_delivered(
    db: Session,
    user: User,
    request_id: int,
    payload: DeliverRequestPayload,
) -> PurchaseRequest:
    req = _load_request_for_detail(db, request_id)
    if not _user_role_set(user).intersection(BUYER_ROLES):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas Comprador ou Admin podem marcar o pedido como entregue.",
        )

    if req.status != RequestStatusEnum.COMPRADO.value:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Apenas pedidos comprados podem ser marcados como entregues.",
        )

    prev_status = req.status
    req.delivered_at = utcnow()
    req.status = RequestStatusEnum.ENTREGUE_AGUARDANDO_CONFIRMACAO.value

    msg = f"{user.full_name} marcou o pedido como entregue ao solicitante."
    if payload.notes:
        msg += f" Observação: {payload.notes}"

    _add_timeline_event(
        db,
        request_id=req.id,
        actor_user_id=user.id,
        event_type=TimelineEventTypeEnum.DELIVERED,
        from_status=prev_status,
        to_status=req.status,
        message=msg,
    )

    db.commit()
    reloaded = _load_request_for_detail(db, req.id)
    return _hydrate_request_detail(db, reloaded)


def confirm_request_receipt(
    db: Session,
    user: User,
    request_id: int,
    payload: ConfirmReceiptPayload,
) -> PurchaseRequest:
    req = _load_request_for_detail(db, request_id)
    if req.status not in {
        RequestStatusEnum.COMPRADO.value,
        RequestStatusEnum.ENTREGUE_AGUARDANDO_CONFIRMACAO.value,
    }:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Apenas pedidos comprados ou entregues podem ter recebimento confirmado.",
        )

    is_original_requester = req.requester_id == user.id
    can_assist = bool(_user_role_set(user).intersection(BUYER_ROLES))

    if not is_original_requester and not can_assist:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas o solicitante original, Comprador ou Admin podem confirmar o recebimento.",
        )

    assisted_note = payload.assisted_note
    if not is_original_requester and (not assisted_note or len(assisted_note) < 3):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Na baixa assistida por terceiros, informe uma observação (assisted_note).",
        )

    prev_status = req.status
    req.received_confirmed_at = utcnow()
    req.received_confirmed_by_id = user.id
    req.status = RequestStatusEnum.CONCLUIDO.value

    if is_original_requester:
        msg = f"{user.full_name} confirmou o recebimento do produto."
        if assisted_note:
            msg += f" Observação: {assisted_note}"
    else:
        msg = f"{user.full_name} realizou baixa assistida de recebimento. Observação: {assisted_note}"

    _add_timeline_event(
        db,
        request_id=req.id,
        actor_user_id=user.id,
        event_type=TimelineEventTypeEnum.CONFIRMED,
        from_status=prev_status,
        to_status=req.status,
        message=msg,
    )

    db.commit()
    reloaded = _load_request_for_detail(db, req.id)
    return _hydrate_request_detail(db, reloaded)


def cancel_purchase_request(
    db: Session,
    user: User,
    request_id: int,
    payload: CancelRequestPayload,
) -> PurchaseRequest:
    req = _load_request_for_detail(db, request_id)
    reason = payload.reason.strip()
    if len(reason) < 3:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Informe o motivo do cancelamento com pelo menos 3 caracteres.",
        )

    user_roles = _user_role_set(user)
    is_privileged = bool(user_roles.intersection(PRIVILEGED_CANCEL_ROLES))
    is_original_requester = req.requester_id == user.id

    if is_privileged:
        allowed_statuses = {
            RequestStatusEnum.AGUARDANDO_APROVACAO.value,
            RequestStatusEnum.AGUARDANDO_FINANCEIRO.value,
            RequestStatusEnum.APROVADO.value,
        }
        if req.status not in allowed_statuses:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Este pedido não pode mais ser cancelado no status atual.",
            )
    elif is_original_requester:
        if req.status != RequestStatusEnum.AGUARDANDO_APROVACAO.value:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="O solicitante só pode cancelar o pedido enquanto ele aguarda aprovação.",
            )
    else:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Você não tem permissão para cancelar este pedido.",
        )

    prev_status = req.status
    req.status = RequestStatusEnum.CANCELADO.value
    req.cancellation_or_rejection_reason = reason

    _add_timeline_event(
        db,
        request_id=req.id,
        actor_user_id=user.id,
        event_type=TimelineEventTypeEnum.CANCELLED,
        from_status=prev_status,
        to_status=req.status,
        message=f"{user.full_name} cancelou o pedido. Motivo: {reason}",
    )

    db.commit()
    reloaded = _load_request_for_detail(db, req.id)
    return _hydrate_request_detail(db, reloaded)


def update_purchase_request(
    db: Session,
    user: User,
    request_id: int,
    payload: PurchaseRequestUpdate,
) -> PurchaseRequest:
    req = _load_request_for_detail(db, request_id)
    user_roles = _user_role_set(user)
    is_admin = RoleEnum.ADMIN.value in user_roles

    if not is_admin and req.requester_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas o solicitante ou um administrador pode editar este pedido.",
        )
    if req.status != RequestStatusEnum.AGUARDANDO_APROVACAO.value:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Só é possível editar pedidos que ainda estejam aguardando aprovação.",
        )

    category = db.get(Category, payload.category_id)
    if category is None or not category.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Categoria inválida ou inativa.",
        )

    department_id = payload.department_id
    if department_id is not None:
        department = db.get(Department, department_id)
        if department is None or not department.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Departamento inválido ou inativo.",
            )

    sys_settings = get_all_system_settings(db)
    require_quote_mode = str(
        sys_settings.get("require_quote_on_create", RequireQuoteModeEnum.NONE.value)
    )
    if require_quote_mode in {
        RequireQuoteModeEnum.VALUE_ONLY.value,
        RequireQuoteModeEnum.VALUE_OR_FILE.value,
        RequireQuoteModeEnum.VALUE_AND_FILE.value,
    } and payload.estimated_total_brl is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Informe o valor estimado (orçamento) para salvar este pedido.",
        )

    changed_fields: list[str] = []
    if req.item_name != payload.item_name:
        changed_fields.append("item")
        req.item_name = payload.item_name
    if req.item_details != payload.item_details:
        changed_fields.append("detalhes")
        req.item_details = payload.item_details
    if req.quantity != payload.quantity or req.unit != payload.unit.value:
        changed_fields.append("quantidade")
        req.quantity = payload.quantity
        req.unit = payload.unit.value
    if req.category_id != category.id:
        changed_fields.append("categoria")
        req.category_id = category.id
    if req.department_id != department_id:
        changed_fields.append("departamento")
        req.department_id = department_id
    if req.urgency != payload.urgency.value or req.urgency_reason != payload.urgency_reason:
        changed_fields.append("urgência")
        req.urgency = payload.urgency.value
        req.urgency_reason = (
            payload.urgency_reason if payload.urgency == UrgencyEnum.URGENTE else None
        )
    if req.estimated_total_brl != payload.estimated_total_brl:
        changed_fields.append("valor estimado")
        req.estimated_total_brl = payload.estimated_total_brl
    if req.supplier_name != payload.supplier_name:
        changed_fields.append("fornecedor")
        req.supplier_name = payload.supplier_name
    if req.suggestion_url != payload.suggestion_url:
        changed_fields.append("link de referência")
        req.suggestion_url = payload.suggestion_url

    if changed_fields:
        summary = ", ".join(changed_fields)
        _add_timeline_event(
            db,
            request_id=req.id,
            actor_user_id=user.id,
            event_type=TimelineEventTypeEnum.UPDATED,
            from_status=req.status,
            to_status=req.status,
            message=f"{user.full_name} editou o pedido ({summary}).",
        )
        db.commit()

    reloaded = _load_request_for_detail(db, req.id)
    return _hydrate_request_detail(db, reloaded)


def add_comment_to_request(
    db: Session,
    user: User,
    request_id: int,
    payload: RequestCommentPayload,
) -> PurchaseRequest:
    req = _load_request_for_detail(db, request_id)
    if _is_only_requester(user) and req.requester_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Você não tem permissão para comentar neste pedido.",
        )

    closed_statuses = {
        RequestStatusEnum.CANCELADO.value,
        RequestStatusEnum.REJEITADO.value,
        RequestStatusEnum.CONCLUIDO.value,
    }
    if req.status in closed_statuses:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Não é possível adicionar recados em pedidos encerrados.",
        )

    _add_timeline_event(
        db,
        request_id=req.id,
        actor_user_id=user.id,
        event_type=TimelineEventTypeEnum.COMMENT,
        from_status=req.status,
        to_status=req.status,
        message=payload.comment,
    )
    db.commit()
    reloaded = _load_request_for_detail(db, req.id)
    return _hydrate_request_detail(db, reloaded)


DELETABLE_INACTIVE_STATUSES = {
    RequestStatusEnum.CANCELADO.value,
    RequestStatusEnum.REJEITADO.value,
}


def delete_inactive_purchase_request(
    db: Session,
    user: User,
    request_id: int,
) -> tuple[int, list[str]]:
    if RoleEnum.ADMIN.value not in _user_role_set(user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas administradores podem excluir pedidos permanentemente.",
        )

    req = _load_request_for_detail(db, request_id)
    if req.status not in DELETABLE_INACTIVE_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Apenas pedidos cancelados ou rejeitados podem ser excluídos.",
        )

    has_stock_link = (
        db.query(StockLot.id).filter(StockLot.request_id == req.id).first() is not None
        or db.query(StockMovement.id).filter(StockMovement.request_id == req.id).first() is not None
    )
    if has_stock_link:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Este pedido possui vínculo no estoque e não pode ser excluído.",
        )

    storage_keys = [q.file_storage_key for q in req.quotes if q.file_storage_key]
    deleted_id = req.id
    db.delete(req)
    db.commit()
    return deleted_id, storage_keys


def cleanup_inactive_purchase_requests(
    db: Session,
    user: User,
) -> tuple[int, list[str]]:
    if RoleEnum.ADMIN.value not in _user_role_set(user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas administradores podem limpar pedidos cancelados ou rejeitados.",
        )

    candidates = (
        db.query(PurchaseRequest)
        .options(selectinload(PurchaseRequest.quotes))
        .filter(PurchaseRequest.status.in_(sorted(DELETABLE_INACTIVE_STATUSES)))
        .all()
    )
    if not candidates:
        return 0, []

    candidate_ids = [item.id for item in candidates]
    linked_lot_ids = {
        row[0]
        for row in db.query(StockLot.request_id)
        .filter(StockLot.request_id.in_(candidate_ids))
        .all()
        if row[0] is not None
    }
    linked_mov_ids = {
        row[0]
        for row in db.query(StockMovement.request_id)
        .filter(StockMovement.request_id.in_(candidate_ids))
        .all()
        if row[0] is not None
    }
    protected_ids = linked_lot_ids | linked_mov_ids

    storage_keys: list[str] = []
    deleted_count = 0
    for req in candidates:
        if req.id in protected_ids:
            continue
        for quote in req.quotes:
            if quote.file_storage_key:
                storage_keys.append(quote.file_storage_key)
        db.delete(req)
        deleted_count += 1

    if deleted_count > 0:
        db.commit()
    return deleted_count, storage_keys


def export_requests_csv(
    db: Session,
    user: User,
    *,
    scope: str = "all",
    status_filter: RequestStatusEnum | str | None = None,
    exclude_inactive: bool = False,
    category_id: int | None = None,
    department_id: int | None = None,
    urgency: UrgencyEnum | str | None = None,
    date_from: date | datetime | None = None,
    date_to: date | datetime | None = None,
    q: str | None = None,
) -> str:
    base_query = _build_filtered_requests_query(
        db,
        user,
        scope=scope,
        status_filter=status_filter,
        exclude_inactive=exclude_inactive,
        category_id=category_id,
        department_id=department_id,
        urgency=urgency,
        date_from=date_from,
        date_to=date_to,
        q=q,
    )
    rows = (
        _apply_scope_ordering(
            base_query.options(
                joinedload(PurchaseRequest.requester),
                joinedload(PurchaseRequest.category),
                joinedload(PurchaseRequest.department),
            ),
            scope=scope,
        )
        .all()
    )

    buffer = io.StringIO()
    buffer.write("\ufeff")
    writer = csv.writer(buffer, delimiter=";", lineterminator="\r\n")
    writer.writerow(
        [
            "Nº",
            "Data Criação",
            "Status",
            "Urgência",
            "Categoria",
            "Departamento",
            "Solicitante",
            "Item",
            "Quantidade",
            "Unidade",
            "Fornecedor",
            "Valor Estimado (R$)",
            "Valor Pago (R$)",
            "Data Compra",
            "Data Confirmação",
            "Motivo Rejeição/Cancelamento",
        ]
    )

    for req in rows:
        writer.writerow(
            [
                req.id,
                _format_datetime_pt(req.created_at),
                STATUS_LABELS_PT.get(req.status, req.status),
                "Urgente" if req.urgency == UrgencyEnum.URGENTE.value else "Normal",
                _sanitize_csv_cell(req.category.name if req.category else ""),
                _sanitize_csv_cell(req.department.name if req.department else ""),
                _sanitize_csv_cell(req.requester.full_name if req.requester else ""),
                _sanitize_csv_cell(req.item_name),
                _format_quantity_pt(req.quantity),
                req.unit,
                _sanitize_csv_cell(req.supplier_name or ""),
                _format_brl_number(req.estimated_total_brl),
                _format_brl_number(req.paid_total_brl),
                _format_datetime_pt(req.purchased_at),
                _format_datetime_pt(req.received_confirmed_at),
                _sanitize_csv_cell(req.cancellation_or_rejection_reason or ""),
            ]
        )

    return buffer.getvalue()
