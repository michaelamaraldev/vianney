from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.enums import StockLotSourceEnum, StockMovementTypeEnum, UnitEnum


def _strip_optional_str(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned if cleaned else None


class StockSummaryRead(BaseModel):
    total_items: int
    below_minimum_count: int
    expiring_30d_count: int
    expired_lots_count: int


class CatalogItemCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=200)
    category_id: int
    default_unit: UnitEnum = UnitEnum.UN
    tracks_expiry: bool = True
    min_stock_quantity: Decimal | None = Field(default=None, ge=0)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Informe o nome do item com pelo menos 2 caracteres.")
        return cleaned


class CatalogItemUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    category_id: int | None = None
    default_unit: UnitEnum | None = None
    tracks_expiry: bool | None = None
    min_stock_quantity: Decimal | None = Field(default=None, ge=0)
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Informe o nome do item com pelo menos 2 caracteres.")
        return cleaned


class CatalogItemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    category_id: int
    category_name: str
    default_unit: UnitEnum
    tracks_expiry: bool
    min_stock_quantity: Decimal | None = None
    is_active: bool
    total_quantity: Decimal
    usable_quantity: Decimal
    expired_quantity: Decimal
    expiring_soon_quantity: Decimal
    next_expiry_date: date | None = None
    is_below_minimum: bool
    created_at: datetime
    updated_at: datetime


class StockLotRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    catalog_item_id: int
    initial_quantity: Decimal
    current_quantity: Decimal
    expiry_date: date | None = None
    source: StockLotSourceEnum
    request_id: int | None = None
    notes: str | None = None
    created_by_id: int
    created_by_name: str | None = None
    is_expired: bool = False
    is_expiring_soon: bool = False
    created_at: datetime


class StockMovementRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    catalog_item_id: int
    catalog_item_name: str | None = None
    lot_id: int | None = None
    movement_type: StockMovementTypeEnum
    quantity: Decimal
    reason: str | None = None
    request_id: int | None = None
    actor_user_id: int
    actor_name: str | None = None
    created_at: datetime


class CatalogItemDetailRead(CatalogItemRead):
    lots: list[StockLotRead] = Field(default_factory=list)
    movements: list[StockMovementRead] = Field(default_factory=list)


class StockMovementListResponse(BaseModel):
    items: list[StockMovementRead]
    total_count: int
    page: int
    page_size: int


class StockEntryCreate(BaseModel):
    catalog_item_id: int
    quantity: Decimal = Field(..., gt=0)
    expiry_date: date | None = None
    source: StockLotSourceEnum = StockLotSourceEnum.INVENTARIO_INICIAL
    request_id: int | None = None
    notes: str | None = Field(default=None, max_length=500)

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, value: str | None) -> str | None:
        return _strip_optional_str(value)


class StockWithdrawPayload(BaseModel):
    quantity: Decimal = Field(..., gt=0)
    reason: str | None = Field(default=None, max_length=500)

    @field_validator("reason")
    @classmethod
    def clean_reason(cls, value: str | None) -> str | None:
        return _strip_optional_str(value)


class StockWithdrawResponse(BaseModel):
    catalog_item: CatalogItemRead
    withdrawn_quantity: Decimal
    movements: list[StockMovementRead]


class StockExpiryLossPayload(BaseModel):
    quantity: Decimal | None = Field(default=None, gt=0)
    reason: str | None = Field(default=None, max_length=500)

    @field_validator("reason")
    @classmethod
    def clean_reason(cls, value: str | None) -> str | None:
        return _strip_optional_str(value)


class StockLotAdjustPayload(BaseModel):
    new_quantity: Decimal = Field(..., ge=0)
    reason: str = Field(..., min_length=3, max_length=500)

    @field_validator("reason")
    @classmethod
    def clean_reason(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise ValueError("Informe o motivo do ajuste com pelo menos 3 caracteres.")
        return cleaned
