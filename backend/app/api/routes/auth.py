from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user, get_db
from app.core.rate_limit import extract_client_ip, login_rate_limiter
from app.core.security import (
    clear_auth_cookie,
    create_access_token,
    hash_password,
    set_auth_cookie,
    verify_password,
)
from app.models.entities import User
from app.models.enums import ApprovalFlowModeEnum, RequireQuoteModeEnum, RoleEnum
from app.schemas.auth import (
    ChangePasswordRequest,
    DepartmentSummary,
    LoginRequest,
    PublicSystemSettingsRead,
    SessionInfoRead,
    UserSessionRead,
)
from app.services.settings_service import get_all_system_settings

router = APIRouter(prefix="/auth", tags=["auth"])


def _build_session_info(db: Session, user: User) -> SessionInfoRead:
    raw_settings = get_all_system_settings(db)
    dept = (
        DepartmentSummary(id=user.department.id, name=user.department.name)
        if user.department is not None
        else None
    )
    user_read = UserSessionRead(
        id=user.id,
        username=user.username,
        full_name=user.full_name,
        email=user.email,
        department=dept,
        roles=[RoleEnum(r) for r in user.roles],
        must_change_password=user.must_change_password,
        is_active=user.is_active,
    )
    public_settings = PublicSystemSettingsRead(
        organization_name=str(raw_settings.get("organization_name", "Associação de Assistência Social São João Vianney")),
        require_quote_on_create=RequireQuoteModeEnum(
            raw_settings.get("require_quote_on_create", RequireQuoteModeEnum.NONE.value)
        ),
        approval_flow_mode=ApprovalFlowModeEnum(
            raw_settings.get("approval_flow_mode", ApprovalFlowModeEnum.SINGLE.value)
        ),
        enable_departments=bool(raw_settings.get("enable_departments", False)),
        enable_stock=bool(raw_settings.get("enable_stock", True)),
        enable_email_notifications=bool(raw_settings.get("enable_email_notifications", True)),
        auto_approve_limit_brl=float(raw_settings.get("auto_approve_limit_brl", 0.0)),
    )
    return SessionInfoRead(user=user_read, settings=public_settings)


@router.get("/public-info")
def get_public_info(db: Session = Depends(get_db)) -> dict[str, str]:
    raw_settings = get_all_system_settings(db)
    return {
        "organization_name": str(raw_settings.get("organization_name", "Associação de Assistência Social São João Vianney")),
    }


@router.post("/login", response_model=SessionInfoRead)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> SessionInfoRead:
    normalized_username = payload.username.strip().lower()
    client_ip = extract_client_ip(request)
    rate_result = login_rate_limiter.check_and_record(client_ip, normalized_username)
    if not rate_result.allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Muitas tentativas de login. Aguarde alguns instantes e tente novamente.",
            headers={"Retry-After": str(rate_result.retry_after_seconds)},
        )

    user = (
        db.query(User)
        .options(joinedload(User.department), joinedload(User.role_entries))
        .filter(User.username == normalized_username)
        .first()
    )
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuário ou senha incorretos. Verifique o que foi digitado e tente novamente.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Seu acesso está desativado. Procure a Administração da associação.",
        )

    token = create_access_token(user_id=user.id, token_version=user.token_version)
    set_auth_cookie(response, token)
    return _build_session_info(db, user)


@router.post("/logout")
def logout(response: Response) -> dict[str, str]:
    clear_auth_cookie(response)
    return {"message": "Sessão encerrada com sucesso."}


@router.get("/me", response_model=SessionInfoRead)
def read_current_session(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SessionInfoRead:
    return _build_session_info(db, current_user)


@router.post("/change-password", response_model=SessionInfoRead)
def change_password(
    payload: ChangePasswordRequest,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SessionInfoRead:
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A senha atual informada está incorreta.",
        )

    new_clean = payload.new_password.strip()
    if len(new_clean) < 6:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A nova senha deve ter pelo menos 6 caracteres.",
        )

    if verify_password(new_clean, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Escolha uma senha nova diferente da senha provisória/atual.",
        )

    current_user.password_hash = hash_password(new_clean)
    current_user.must_change_password = False
    current_user.token_version += 1
    db.commit()
    db.refresh(current_user)

    new_token = create_access_token(user_id=current_user.id, token_version=current_user.token_version)
    set_auth_cookie(response, new_token)
    return _build_session_info(db, current_user)
