from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Literal
from urllib.parse import quote as url_quote

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Body,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    UploadFile,
    status,
)
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.api.deps import get_db, require_active_ready_user
from app.models.entities import PurchaseRequest, RequestQuote, User
from app.models.enums import QuoteTypeEnum, RequestStatusEnum, UrgencyEnum
from app.schemas.requests import (
    ApproveRequestPayload,
    CancelRequestPayload,
    CleanupInactiveRequestsResponse,
    ConfirmReceiptPayload,
    DeleteRequestResponse,
    DeliverRequestPayload,
    PurchaseCompletePayload,
    PurchaseRequestCreate,
    PurchaseRequestDetailRead,
    PurchaseRequestListResponse,
    PurchaseRequestUpdate,
    RejectRequestPayload,
    RequestCommentPayload,
    RequestQuoteRead,
)
from app.services.notifications import (
    schedule_notify_request_approved,
    schedule_notify_request_created,
    schedule_notify_request_delivered,
    schedule_notify_request_rejected,
)
from app.services.request_workflow import (
    add_comment_to_request,
    add_quote_to_request,
    approve_purchase_request,
    cancel_purchase_request,
    cleanup_inactive_purchase_requests,
    confirm_request_receipt,
    create_purchase_request,
    delete_inactive_purchase_request,
    export_requests_csv,
    get_purchase_request_detail,
    list_purchase_requests,
    mark_request_delivered,
    mark_request_purchased,
    reject_purchase_request,
    update_purchase_request,
)
from app.services.storage import get_storage_backend

router = APIRouter(prefix="/requests", tags=["requests"])

RequestScope = Literal["mine", "to_approve", "to_buy", "all"]


@router.get("/export.csv")
def export_purchase_requests_csv(
    scope: RequestScope = "all",
    status_filter: RequestStatusEnum | None = Query(default=None, alias="status"),
    exclude_inactive: bool = False,
    category_id: int | None = None,
    department_id: int | None = None,
    urgency: UrgencyEnum | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    q: str | None = None,
    current_user: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> Response:
    csv_content = export_requests_csv(
        db,
        current_user,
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
    return Response(
        content=csv_content.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="pedidos_compra.csv"'},
    )


@router.post("/cleanup-inactive", response_model=CleanupInactiveRequestsResponse)
async def cleanup_inactive_requests(
    current_user: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> CleanupInactiveRequestsResponse:
    deleted_count, storage_keys = cleanup_inactive_purchase_requests(db, current_user)
    deleted_files = 0
    if storage_keys:
        storage = get_storage_backend()
        for key in storage_keys:
            if await storage.delete_file(key):
                deleted_files += 1
    return CleanupInactiveRequestsResponse(
        deleted_count=deleted_count,
        deleted_files=deleted_files,
    )


@router.get("", response_model=PurchaseRequestListResponse)
def list_requests(
    scope: RequestScope = "mine",
    status_filter: RequestStatusEnum | None = Query(default=None, alias="status"),
    exclude_inactive: bool = False,
    category_id: int | None = None,
    department_id: int | None = None,
    urgency: UrgencyEnum | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    q: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> PurchaseRequestListResponse:
    return list_purchase_requests(
        db,
        current_user,
        scope=scope,
        status_filter=status_filter,
        exclude_inactive=exclude_inactive,
        category_id=category_id,
        department_id=department_id,
        urgency=urgency,
        date_from=date_from,
        date_to=date_to,
        q=q,
        page=page,
        page_size=page_size,
    )


@router.post("", response_model=PurchaseRequestDetailRead, status_code=status.HTTP_201_CREATED)
def create_request(
    payload: PurchaseRequestCreate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> PurchaseRequest:
    req = create_purchase_request(db, current_user, payload)
    schedule_notify_request_created(db, background_tasks, req)
    return req


@router.get("/{request_id}", response_model=PurchaseRequestDetailRead)
def get_request_detail(
    request_id: int,
    current_user: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> PurchaseRequest:
    return get_purchase_request_detail(db, current_user, request_id)


@router.patch("/{request_id}", response_model=PurchaseRequestDetailRead)
def update_request(
    request_id: int,
    payload: PurchaseRequestUpdate,
    current_user: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> PurchaseRequest:
    return update_purchase_request(db, current_user, request_id, payload)


@router.delete("/{request_id}", response_model=DeleteRequestResponse)
async def delete_request(
    request_id: int,
    current_user: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> DeleteRequestResponse:
    deleted_id, storage_keys = delete_inactive_purchase_request(db, current_user, request_id)
    deleted_files = 0
    if storage_keys:
        storage = get_storage_backend()
        for key in storage_keys:
            if await storage.delete_file(key):
                deleted_files += 1
    return DeleteRequestResponse(deleted_id=deleted_id, deleted_files=deleted_files)


@router.post(
    "/{request_id}/comments",
    response_model=PurchaseRequestDetailRead,
    status_code=status.HTTP_201_CREATED,
)
def add_request_comment(
    request_id: int,
    payload: RequestCommentPayload,
    current_user: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> PurchaseRequest:
    return add_comment_to_request(db, current_user, request_id, payload)


@router.post(
    "/{request_id}/quotes",
    response_model=RequestQuoteRead,
    status_code=status.HTTP_201_CREATED,
)
async def upload_request_quote(
    request_id: int,
    quote_type: QuoteTypeEnum = Form(...),
    amount_brl: Decimal | None = Form(default=None),
    supplier_name: str | None = Form(default=None),
    supplier_url: str | None = Form(default=None),
    notes: str | None = Form(default=None),
    file: UploadFile | None = File(default=None),
    current_user: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> RequestQuote:
    stored_file = await get_storage_backend().save_upload(file) if file is not None else None
    return add_quote_to_request(
        db,
        current_user,
        request_id,
        quote_type=quote_type,
        amount_brl=amount_brl,
        supplier_name=supplier_name,
        supplier_url=supplier_url,
        notes=notes,
        stored_file=stored_file,
    )


@router.get("/{request_id}/quotes/{quote_id}/file")
async def download_request_quote_file(
    request_id: int,
    quote_id: int,
    current_user: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> Response:
    # Valida existência e permissão de visualização do pedido
    get_purchase_request_detail(db, current_user, request_id)

    quote = (
        db.query(RequestQuote)
        .filter(
            RequestQuote.id == quote_id,
            RequestQuote.request_id == request_id,
        )
        .first()
    )
    if quote is None or not quote.file_storage_key:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Anexo de orçamento não encontrado.",
        )

    storage = get_storage_backend()
    file_bytes = await storage.read_file(quote.file_storage_key)

    raw_name = Path(quote.file_original_name or quote.file_storage_key).name
    ascii_fallback = "".join(
        ch if 32 <= ord(ch) < 127 and ch not in {'"', "\\", ";"} else "_"
        for ch in raw_name
    ).strip() or "anexo"
    utf8_name = url_quote(raw_name, safe="")
    content_disposition = f'attachment; filename="{ascii_fallback}"; filename*=UTF-8\'\'{utf8_name}'

    return Response(
        content=file_bytes,
        media_type=quote.file_mime_type or "application/octet-stream",
        headers={"Content-Disposition": content_disposition},
    )


@router.post("/{request_id}/approve", response_model=PurchaseRequestDetailRead)
def approve_request(
    request_id: int,
    background_tasks: BackgroundTasks,
    payload: ApproveRequestPayload = Body(default_factory=ApproveRequestPayload),
    current_user: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> PurchaseRequest:
    req = approve_purchase_request(db, current_user, request_id, payload)
    schedule_notify_request_approved(db, background_tasks, req)
    return req


@router.post("/{request_id}/reject", response_model=PurchaseRequestDetailRead)
def reject_request(
    request_id: int,
    payload: RejectRequestPayload,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> PurchaseRequest:
    req = reject_purchase_request(db, current_user, request_id, payload)
    schedule_notify_request_rejected(db, background_tasks, req)
    return req


@router.post("/{request_id}/purchase", response_model=PurchaseRequestDetailRead)
def purchase_request(
    request_id: int,
    payload: PurchaseCompletePayload = Body(default_factory=PurchaseCompletePayload),
    current_user: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> PurchaseRequest:
    return mark_request_purchased(db, current_user, request_id, payload)


@router.post("/{request_id}/deliver", response_model=PurchaseRequestDetailRead)
def deliver_request(
    request_id: int,
    background_tasks: BackgroundTasks,
    payload: DeliverRequestPayload = Body(default_factory=DeliverRequestPayload),
    current_user: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> PurchaseRequest:
    req = mark_request_delivered(db, current_user, request_id, payload)
    schedule_notify_request_delivered(db, background_tasks, req)
    return req


@router.post("/{request_id}/confirm-receipt", response_model=PurchaseRequestDetailRead)
def confirm_receipt(
    request_id: int,
    payload: ConfirmReceiptPayload = Body(default_factory=ConfirmReceiptPayload),
    current_user: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> PurchaseRequest:
    return confirm_request_receipt(db, current_user, request_id, payload)


@router.post("/{request_id}/cancel", response_model=PurchaseRequestDetailRead)
def cancel_request(
    request_id: int,
    payload: CancelRequestPayload,
    current_user: User = Depends(require_active_ready_user),
    db: Session = Depends(get_db),
) -> PurchaseRequest:
    return cancel_purchase_request(db, current_user, request_id, payload)
