from collections.abc import Callable, Generator

import jwt
from fastapi import Cookie, Depends, HTTPException, status
from sqlalchemy.orm import Session, joinedload

from app.core.config import settings
from app.core.security import decode_access_token
from app.db.session import SessionLocal
from app.models.entities import User
from app.models.enums import RoleEnum


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_current_user(
    db: Session = Depends(get_db),
    session_token: str | None = Cookie(default=None, alias=settings.COOKIE_NAME),
) -> User:
    if not session_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sessão não iniciada. Faça login para continuar.",
        )

    try:
        payload = decode_access_token(session_token)
        user_id = int(payload["sub"])
        token_version = int(payload.get("ver", 1))
    except (jwt.PyJWTError, KeyError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sua sessão expirou. Faça login novamente.",
        )

    user = (
        db.query(User)
        .options(joinedload(User.department), joinedload(User.role_entries))
        .filter(User.id == user_id)
        .first()
    )
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuário inativo ou não encontrado.",
        )

    if user.token_version != token_version:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sua senha ou sessão foi alterada. Entre novamente.",
        )

    return user


def require_active_ready_user(current_user: User = Depends(get_current_user)) -> User:
    if current_user.must_change_password:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "PASSWORD_CHANGE_REQUIRED",
                "message": "Por segurança, defina sua nova senha antes de usar o sistema.",
            },
        )
    return current_user


def require_roles(*allowed_roles: RoleEnum) -> Callable[[User], User]:
    allowed_values = {role.value for role in allowed_roles} | {RoleEnum.ADMIN.value}

    def _checker(current_user: User = Depends(require_active_ready_user)) -> User:
        user_roles = set(current_user.roles)
        if not user_roles.intersection(allowed_values):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Você não tem permissão para acessar esta área.",
            )
        return current_user

    return _checker
