from datetime import datetime
from decimal import Decimal
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.enums import (
    ApprovalDecisionEnum,
    QuoteTypeEnum,
    RequestStatusEnum,
    TimelineEventTypeEnum,
    UnitEnum,
    UrgencyEnum,
)


def _strip_optional_str(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned if cleaned else None


def validate_safe_http_url(value: str | None) -> str | None:
    cleaned = _strip_optional_str(value)
    if cleaned is None:
        return None
    if any(ord(ch) < 32 for ch in cleaned):
        raise ValueError("Informe um link válido iniciado por http:// ou https://.")
    lowered = cleaned.lower()
    if not (lowered.startswith("http://") or lowered.startswith("https://")):
        raise ValueError("O link deve começar com http:// ou https://.")
    parsed = urlparse(cleaned)
    if parsed.scheme.lower() not in {"http", "https"} or not parsed.netloc:
        raise ValueError("Informe um link válido iniciado por http:// ou https://.")
    return cleaned


class UserBriefRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    full_name: str


class CategoryBriefRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str


class DepartmentBriefRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str


class PurchaseRequestCreate(BaseModel):
    category_id: int
    department_id: int | None = None
    catalog_item_id: int | None = None
    item_name: str = Field(..., min_length=2, max_length=200)
    item_details: str | None = Field(default=None, max_length=4000)
    quantity: Decimal = Field(..., gt=0)
    unit: UnitEnum = UnitEnum.UN
    suggestion_url: str | None = Field(default=None, max_length=1000)
    urgency: UrgencyEnum = UrgencyEnum.NORMAL
    urgency_reason: str | None = Field(default=None, max_length=500)
    estimated_total_brl: Decimal | None = Field(default=None, ge=0)
    supplier_name: str | None = Field(default=None, max_length=200)

    @field_validator("item_name")
    @classmethod
    def clean_item_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Informe o nome do item com pelo menos 2 caracteres.")
        return cleaned

    @field_validator("item_details", "urgency_reason", "supplier_name")
    @classmethod
    def clean_optional_fields(cls, value: str | None) -> str | None:
        return _strip_optional_str(value)

    @field_validator("suggestion_url")
    @classmethod
    def clean_suggestion_url(cls, value: str | None) -> str | None:
        return validate_safe_http_url(value)

    @model_validator(mode="after")
    def validate_urgency_reason(self) -> "PurchaseRequestCreate":
        if self.urgency == UrgencyEnum.URGENTE:
            if not self.urgency_reason or len(self.urgency_reason.strip()) < 10:
                raise ValueError(
                    "Para pedidos urgentes, informe a justificativa com pelo menos 10 caracteres."
                )
        return self


class RequestQuoteRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    request_id: int
    uploaded_by_id: int
    uploaded_by: UserBriefRead | None = None
    quote_type: QuoteTypeEnum
    amount_brl: Decimal | None = None
    supplier_name: str | None = None
    supplier_url: str | None = None
    file_original_name: str | None = None
    file_mime_type: str | None = None
    file_size_bytes: int | None = None
    has_file: bool = False
    notes: str | None = None
    created_at: datetime


class RequestApprovalRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    request_id: int
    step_order: int
    required_role: str
    decision: ApprovalDecisionEnum
    reason: str | None = None
    decided_by_id: int
    decided_by: UserBriefRead | None = None
    decided_at: datetime


class RequestTimelineRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    request_id: int
    actor_user_id: int
    actor_user: UserBriefRead | None = None
    event_type: TimelineEventTypeEnum
    from_status: RequestStatusEnum | None = None
    to_status: RequestStatusEnum | None = None
    message: str
    created_at: datetime


class PurchaseRequestSummaryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    item_name: str
    item_details: str | None = None
    quantity: Decimal
    unit: UnitEnum
    suggestion_url: str | None = None
    urgency: UrgencyEnum
    urgency_reason: str | None = None
    status: RequestStatusEnum
    estimated_total_brl: Decimal | None = None
    paid_total_brl: Decimal | None = None
    supplier_name: str | None = None
    cancellation_or_rejection_reason: str | None = None
    purchased_at: datetime | None = None
    delivered_at: datetime | None = None
    received_confirmed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime

    requester: UserBriefRead
    category: CategoryBriefRead
    department: DepartmentBriefRead | None = None
    quotes_count: int = 0


class PurchaseRequestDetailRead(PurchaseRequestSummaryRead):
    catalog_item_id: int | None = None
    stock_entry_registered: bool = False
    quotes: list[RequestQuoteRead] = Field(default_factory=list)
    approvals: list[RequestApprovalRead] = Field(default_factory=list)
    timeline_events: list[RequestTimelineRead] = Field(default_factory=list)
    assigned_buyer: UserBriefRead | None = None
    purchased_by: UserBriefRead | None = None
    received_confirmed_by: UserBriefRead | None = None


class PurchaseRequestListResponse(BaseModel):
    items: list[PurchaseRequestSummaryRead]
    total_count: int
    total_estimated_brl: Decimal
    total_paid_brl: Decimal
    page: int
    page_size: int


class ApproveRequestPayload(BaseModel):
    notes: str | None = Field(default=None, max_length=1000)

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, value: str | None) -> str | None:
        return _strip_optional_str(value)


class RejectRequestPayload(BaseModel):
    reason: str = Field(..., min_length=3, max_length=1000)

    @field_validator("reason")
    @classmethod
    def clean_reason(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise ValueError("Informe o motivo da rejeição com pelo menos 3 caracteres.")
        return cleaned


class PurchaseCompletePayload(BaseModel):
    paid_total_brl: Decimal | None = Field(default=None, ge=0)
    supplier_name: str | None = Field(default=None, max_length=200)
    notes: str | None = Field(default=None, max_length=1000)

    @field_validator("supplier_name", "notes")
    @classmethod
    def clean_optional(cls, value: str | None) -> str | None:
        return _strip_optional_str(value)


class DeliverRequestPayload(BaseModel):
    notes: str | None = Field(default=None, max_length=1000)

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, value: str | None) -> str | None:
        return _strip_optional_str(value)


class ConfirmReceiptPayload(BaseModel):
    assisted_note: str | None = Field(default=None, max_length=1000)

    @field_validator("assisted_note")
    @classmethod
    def clean_note(cls, value: str | None) -> str | None:
        return _strip_optional_str(value)


class CancelRequestPayload(BaseModel):
    reason: str = Field(..., min_length=3, max_length=1000)

    @field_validator("reason")
    @classmethod
    def clean_reason(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise ValueError("Informe o motivo do cancelamento com pelo menos 3 caracteres.")
        return cleaned


class PurchaseRequestUpdate(BaseModel):
    category_id: int
    department_id: int | None = None
    item_name: str = Field(..., min_length=2, max_length=200)
    item_details: str | None = Field(default=None, max_length=4000)
    quantity: Decimal = Field(..., gt=0)
    unit: UnitEnum = UnitEnum.UN
    suggestion_url: str | None = Field(default=None, max_length=1000)
    urgency: UrgencyEnum = UrgencyEnum.NORMAL
    urgency_reason: str | None = Field(default=None, max_length=500)
    estimated_total_brl: Decimal | None = Field(default=None, ge=0)
    supplier_name: str | None = Field(default=None, max_length=200)

    @field_validator("item_name")
    @classmethod
    def clean_item_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Informe o nome do item com pelo menos 2 caracteres.")
        return cleaned

    @field_validator("item_details", "urgency_reason", "supplier_name")
    @classmethod
    def clean_optional_fields(cls, value: str | None) -> str | None:
        return _strip_optional_str(value)

    @field_validator("suggestion_url")
    @classmethod
    def clean_suggestion_url(cls, value: str | None) -> str | None:
        return validate_safe_http_url(value)

    @model_validator(mode="after")
    def validate_urgency_reason(self) -> "PurchaseRequestUpdate":
        if self.urgency == UrgencyEnum.URGENTE:
            if not self.urgency_reason or len(self.urgency_reason.strip()) < 10:
                raise ValueError(
                    "Para pedidos urgentes, informe a justificativa com pelo menos 10 caracteres."
                )
        return self


class RequestCommentPayload(BaseModel):
    comment: str = Field(..., min_length=2, max_length=1000)

    @field_validator("comment")
    @classmethod
    def clean_comment(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Escreva um recado com pelo menos 2 caracteres.")
        return cleaned


class DeleteRequestResponse(BaseModel):
    deleted_id: int
    deleted_files: int = 0


class CleanupInactiveRequestsResponse(BaseModel):
    deleted_count: int
    deleted_files: int = 0
