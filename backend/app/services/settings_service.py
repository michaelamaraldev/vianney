import json
from typing import Any

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.entities import SystemSetting
from app.models.enums import ApprovalFlowModeEnum, RequireQuoteModeEnum

DEFAULT_SYSTEM_SETTINGS: dict[str, Any] = {
    "organization_name": settings.SEED_ORG_NAME,
    "require_quote_on_create": RequireQuoteModeEnum.NONE.value,
    "approval_flow_mode": ApprovalFlowModeEnum.SINGLE.value,
    "enable_departments": False,
    "enable_stock": True,
    "enable_email_notifications": True,
    "auto_approve_limit_brl": 0.0,
}


def get_all_system_settings(db: Session) -> dict[str, Any]:
    merged = dict(DEFAULT_SYSTEM_SETTINGS)
    rows = db.query(SystemSetting).all()
    for row in rows:
        try:
            merged[row.key] = json.loads(row.value_json)
        except json.JSONDecodeError:
            merged[row.key] = row.value_json
    return merged


def upsert_system_setting(db: Session, key: str, value: Any) -> SystemSetting:
    serialized = json.dumps(value, ensure_ascii=False)
    existing = db.get(SystemSetting, key)
    if existing is None:
        existing = SystemSetting(key=key, value_json=serialized)
        db.add(existing)
    else:
        existing.value_json = serialized
    return existing


def ensure_default_settings(db: Session) -> None:
    for key, default_val in DEFAULT_SYSTEM_SETTINGS.items():
        if db.get(SystemSetting, key) is None:
            db.add(SystemSetting(key=key, value_json=json.dumps(default_val, ensure_ascii=False)))
