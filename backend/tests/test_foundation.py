import asyncio
import io
from pathlib import Path

from fastapi import UploadFile
from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import Session

from app.core.config import PROJECT_ROOT, settings
from app.main import create_app
from app.models.entities import User
from app.seed import run_seed
from app.services.storage import LocalStorageBackend


def test_health_check(client: TestClient) -> None:
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "database": "ok"}


def test_seed_is_idempotent(db_session: Session) -> None:
    first = run_seed(db_session, with_demo_users=True)
    second = run_seed(db_session, with_demo_users=True)
    assert first == second
    assert first["categories"] == 6
    assert first["departments"] == 3
    assert first["users"] == 4


def test_full_auth_lifecycle_and_forced_password_change(
    client: TestClient,
    db_session: Session,
) -> None:
    run_seed(db_session, with_demo_users=True)

    # 1. Sem cookie -> 401
    assert client.get("/api/auth/me").status_code == 401

    # 2. Senha incorreta -> 401 amigavel
    wrong = client.post(
        "/api/auth/login",
        json={"username": settings.SEED_ADMIN_USERNAME, "password": "wrongpassword"},
    )
    assert wrong.status_code == 401

    # 3. Login com admin inicial (case-insensitive + espacos) -> must_change_password=True
    login_resp = client.post(
        "/api/auth/login",
        json={
            "username": f"  {settings.SEED_ADMIN_USERNAME.upper()}  ",
            "password": settings.SEED_ADMIN_PASSWORD,
        },
    )
    assert login_resp.status_code == 200
    assert settings.COOKIE_NAME in login_resp.cookies
    body = login_resp.json()
    assert body["user"]["username"] == settings.SEED_ADMIN_USERNAME
    assert body["user"]["must_change_password"] is True

    # 4. Enquanto must_change_password=True, rotas de negocio retornam 403 PASSWORD_CHANGE_REQUIRED
    blocked = client.get("/api/categories")
    assert blocked.status_code == 403
    assert blocked.json()["detail"]["code"] == "PASSWORD_CHANGE_REQUIRED"

    # 5. Trocar para a mesma senha deve falhar
    same_pw = client.post(
        "/api/auth/change-password",
        json={
            "current_password": settings.SEED_ADMIN_PASSWORD,
            "new_password": settings.SEED_ADMIN_PASSWORD,
        },
    )
    assert same_pw.status_code == 400

    # 6. Trocar para nova senha valida desbloqueia a sessao
    changed = client.post(
        "/api/auth/change-password",
        json={
            "current_password": settings.SEED_ADMIN_PASSWORD,
            "new_password": "novaSenhaSegura2026",
        },
    )
    assert changed.status_code == 200
    assert changed.json()["user"]["must_change_password"] is False

    # 7. Agora consegue acessar categorias e configuracoes de Admin
    cats = client.get("/api/categories")
    assert cats.status_code == 200
    assert len(cats.json()) == 6

    admin_settings = client.get("/api/admin/settings")
    assert admin_settings.status_code == 200
    assert admin_settings.json()["approval_flow_mode"] == "SINGLE"

    # 8. Logout invalida cookie no cliente
    out = client.post("/api/auth/logout")
    assert out.status_code == 200
    assert client.get("/api/auth/me").status_code == 401


def test_rbac_blocks_non_admin_and_inactive_users(
    client: TestClient,
    db_session: Session,
) -> None:
    run_seed(db_session, with_demo_users=True)

    # Maria e apenas SOLICITANTE
    resp = client.post("/api/auth/login", json={"username": "maria.silva", "password": "123456"})
    assert resp.status_code == 200
    assert resp.json()["user"]["roles"] == ["SOLICITANTE"]

    # Maria ve categorias, mas nao acessa rota de ADMIN
    assert client.get("/api/categories").status_code == 200
    assert client.get("/api/admin/settings").status_code == 403

    # Se Admin desativar Maria, a sessao existente para de funcionar imediatamente
    maria = db_session.query(User).filter(User.username == "maria.silva").one()
    maria.is_active = False
    db_session.commit()

    assert client.get("/api/auth/me").status_code == 401


def test_local_storage_magic_bytes_validation(tmp_path: Path) -> None:
    storage = LocalStorageBackend(str(tmp_path))

    # PDF valido
    valid_pdf = UploadFile(filename="orcamento.pdf", file=io.BytesIO(b"%PDF-1.7 conteudo de teste"))
    saved = asyncio.run(storage.save_upload(valid_pdf))
    assert saved.mime_type == "application/pdf"
    assert storage.resolve_local_path(saved.storage_key).is_file()

    # Executavel disfarcado de PDF -> bloqueado
    fake_pdf = UploadFile(filename="malicioso.pdf", file=io.BytesIO(b"MZ\x90\x00executavel"))
    with pytest.raises(Exception) as exc_info:
        asyncio.run(storage.save_upload(fake_pdf))
    assert getattr(exc_info.value, "status_code", None) == 400


def test_unified_production_spa_serving() -> None:
    dist_dir = PROJECT_ROOT / "frontend" / "dist"
    if not (dist_dir / "index.html").is_file():
        pytest.skip("Build do frontend nao encontrado em frontend/dist")

    prod_app = create_app(static_dir_override=str(dist_dir))
    with TestClient(prod_app) as prod_client:
        root_resp = prod_client.get("/")
        assert root_resp.status_code == 200
        assert '<div id="root"></div>' in root_resp.text

        spa_route = prod_client.get("/meus-pedidos")
        assert spa_route.status_code == 200
        assert '<div id="root"></div>' in spa_route.text

        missing_api = prod_client.get("/api/rota-inexistente")
        assert missing_api.status_code == 404
