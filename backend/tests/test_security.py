import csv
import io
from pathlib import Path

from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.rate_limit import login_rate_limiter
from app.core.security import hash_password
from app.main import create_app
from app.models.entities import Category, User, UserRole
from app.models.enums import RoleEnum
from app.seed import run_seed


@pytest.fixture(autouse=True)
def _reset_login_rate_limiter() -> None:
    login_rate_limiter.reset()
    yield
    login_rate_limiter.reset()


def _login(client: TestClient, username: str, password: str, headers: dict[str, str] | None = None):
    return client.post(
        "/api/auth/login",
        json={"username": username, "password": password},
        headers=headers or {},
    )


def _create_extra_requester(db_session: Session, username: str, full_name: str) -> User:
    user = User(
        username=username,
        full_name=full_name,
        email=f"{username}@vianney.org.br",
        password_hash=hash_password("123456"),
        must_change_password=False,
        is_active=True,
    )
    db_session.add(user)
    db_session.flush()
    db_session.add(UserRole(user_id=user.id, role=RoleEnum.SOLICITANTE.value))
    db_session.commit()
    db_session.refresh(user)
    return user


def test_security_headers_present_on_api_and_spa(
    client: TestClient,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.headers["X-Content-Type-Options"] == "nosniff"
    assert resp.headers["X-Frame-Options"] == "DENY"
    assert resp.headers["Referrer-Policy"] == "strict-origin-when-cross-origin"
    assert resp.headers["Permissions-Policy"] == "camera=(), microphone=(), geolocation=()"
    csp = resp.headers["Content-Security-Policy"]
    assert "object-src 'none'" in csp
    assert "frame-ancestors 'none'" in csp
    assert "Strict-Transport-Security" not in resp.headers

    # Também presente em respostas 401 (/api/auth/me sem sessão)
    unauth = client.get("/api/auth/me")
    assert unauth.status_code == 401
    assert unauth.headers["X-Content-Type-Options"] == "nosniff"
    assert unauth.headers["X-Frame-Options"] == "DENY"

    # HSTS ativo quando COOKIE_SECURE=True e /api/docs desabilitável via ENABLE_API_DOCS=False
    fake_dist = tmp_path / "dist"
    fake_dist.mkdir()
    (fake_dist / "index.html").write_text("<!doctype html><html><body>SPA</body></html>", encoding="utf-8")

    monkeypatch.setattr(settings, "COOKIE_SECURE", True)
    monkeypatch.setattr(settings, "ENABLE_API_DOCS", False)
    hardened_app = create_app(static_dir_override=str(fake_dist))
    with TestClient(hardened_app) as hardened_client:
        spa_resp = hardened_client.get("/")
        assert spa_resp.status_code == 200
        assert spa_resp.headers["Strict-Transport-Security"] == "max-age=31536000; includeSubDomains"
        assert spa_resp.headers["X-Frame-Options"] == "DENY"

        docs_resp = hardened_client.get("/api/docs")
        assert docs_resp.status_code == 404
        openapi_resp = hardened_client.get("/api/openapi.json")
        assert openapi_resp.status_code == 404


def test_login_rate_limit_returns_429_with_retry_after_and_respects_forwarded_ip(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    run_seed(db_session, with_demo_users=True)
    monkeypatch.setattr(settings, "LOGIN_RATE_LIMIT_MAX_ATTEMPTS", 3)
    monkeypatch.setattr(settings, "LOGIN_RATE_LIMIT_WINDOW_SECONDS", 60)

    attacker_headers = {"X-Forwarded-For": "203.0.113.10, 10.0.0.1"}
    for _ in range(3):
        resp = _login(client, "maria.silva", "senha-errada", headers=attacker_headers)
        assert resp.status_code == 401

    blocked = _login(client, "maria.silva", "senha-errada", headers=attacker_headers)
    assert blocked.status_code == 429
    assert "Retry-After" in blocked.headers
    assert int(blocked.headers["Retry-After"]) >= 1

    # Outro IP legítimo não é bloqueado pelo atacante
    other_ip_resp = _login(
        client,
        "maria.silva",
        "123456",
        headers={"X-Forwarded-For": "198.51.100.25"},
    )
    assert other_ip_resp.status_code == 200

    # Header X-Forwarded-For inválido cai com segurança no IP do socket sem falhar
    invalid_xff = _login(
        client,
        "maria.silva",
        "123456",
        headers={"X-Forwarded-For": "not-an-ip, 198.51.100.99"},
    )
    assert invalid_xff.status_code == 200


def test_idor_blocks_other_requester_from_request_and_quote_files_and_uploads(
    client: TestClient,
    db_session: Session,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    run_seed(db_session, with_demo_users=True)
    monkeypatch.setattr(settings, "STORAGE_BACKEND", "local")
    monkeypatch.setattr(settings, "LOCAL_UPLOAD_DIR", str(tmp_path / "uploads"))

    _create_extra_requester(db_session, "ana.solicitante", "Ana Solicitante")
    category = db_session.query(Category).first()
    assert category is not None

    # Maria cria pedido e anexa orçamento com arquivo
    assert _login(client, "maria.silva", "123456").status_code == 200
    created = client.post(
        "/api/requests",
        json={
            "category_id": category.id,
            "item_name": "Caderno Espiral",
            "quantity": 5,
            "unit": "un",
            "estimated_total_brl": "50.00",
        },
    )
    assert created.status_code == 201
    maria_req_id = created.json()["id"]

    upload = client.post(
        f"/api/requests/{maria_req_id}/quotes",
        data={
            "quote_type": "ESTIMATIVA_SOLICITANTE",
            "amount_brl": "50.00",
            "supplier_name": "Papelaria Local",
        },
        files={"file": ("orcamento.pdf", b"%PDF-1.4\n%fake-pdf-content\n", "application/pdf")},
    )
    assert upload.status_code == 201
    maria_quote_id = upload.json()["id"]

    # Ana (outro SOLICITANTE puro) tenta acessar pedido, baixar anexo e anexar orçamento -> 403
    assert _login(client, "ana.solicitante", "123456").status_code == 200
    assert client.get(f"/api/requests/{maria_req_id}").status_code == 403
    assert client.get(f"/api/requests/{maria_req_id}/quotes/{maria_quote_id}/file").status_code == 403
    idor_upload = client.post(
        f"/api/requests/{maria_req_id}/quotes",
        data={"quote_type": "ESTIMATIVA_SOLICITANTE", "amount_brl": "10.00"},
    )
    assert idor_upload.status_code == 403

    # Ana cria pedido próprio e tenta baixar quote_id da Maria usando o próprio request_id -> 404
    ana_req = client.post(
        "/api/requests",
        json={"category_id": category.id, "item_name": "Caneta Azul", "quantity": 10, "unit": "un"},
    )
    assert ana_req.status_code == 201
    ana_req_id = ana_req.json()["id"]
    assert client.get(f"/api/requests/{ana_req_id}/quotes/{maria_quote_id}/file").status_code == 404

    # Aprovador aprova o pedido de Maria; depois disso, Maria (SOLICITANTE puro) não pode mais anexar orçamento
    assert _login(client, "carlos.coord", "123456").status_code == 200
    assert client.post(f"/api/requests/{maria_req_id}/approve", json={}).status_code == 200

    assert _login(client, "maria.silva", "123456").status_code == 200
    closed_upload = client.post(
        f"/api/requests/{maria_req_id}/quotes",
        data={"quote_type": "ESTIMATIVA_SOLICITANTE", "amount_brl": "45.00"},
    )
    assert closed_upload.status_code == 403


@pytest.mark.parametrize(
    "bad_url",
    [
        "javascript:alert(1)",
        "JAVASCRIPT:alert(document.cookie)",
        "  data:text/html,<script>alert(1)</script>",
        "vbscript:msgbox(1)",
        "file:///etc/passwd",
        "ftp://exemplo.com/arquivo.pdf",
    ],
)
def test_malicious_urls_rejected_with_422_on_request_and_quote(
    client: TestClient,
    db_session: Session,
    bad_url: str,
) -> None:
    run_seed(db_session, with_demo_users=True)
    category = db_session.query(Category).first()
    assert category is not None

    assert _login(client, "maria.silva", "123456").status_code == 200

    # Bloqueio em suggestion_url na criação de pedido
    bad_req = client.post(
        "/api/requests",
        json={
            "category_id": category.id,
            "item_name": "Mouse Óptico",
            "quantity": 1,
            "unit": "un",
            "suggestion_url": bad_url,
        },
    )
    assert bad_req.status_code == 422

    # Pedido válido com https:// funciona
    good_req = client.post(
        "/api/requests",
        json={
            "category_id": category.id,
            "item_name": "Mouse Óptico",
            "quantity": 1,
            "unit": "un",
            "suggestion_url": "https://exemplo.com/mouse",
        },
    )
    assert good_req.status_code == 201
    req_id = good_req.json()["id"]

    # Bloqueio em supplier_url ao anexar orçamento
    bad_quote = client.post(
        f"/api/requests/{req_id}/quotes",
        data={
            "quote_type": "ESTIMATIVA_SOLICITANTE",
            "supplier_url": bad_url,
        },
    )
    assert bad_quote.status_code == 422


def test_csv_export_neutralizes_formula_injection_without_altering_numbers(
    client: TestClient,
    db_session: Session,
) -> None:
    run_seed(db_session, with_demo_users=True)
    category = db_session.query(Category).first()
    assert category is not None

    assert _login(client, "maria.silva", "123456").status_code == 200
    created = client.post(
        "/api/requests",
        json={
            "category_id": category.id,
            "item_name": "=cmd|' /C calc'!A0",
            "quantity": 2,
            "unit": "un",
            "estimated_total_brl": "125.50",
            "supplier_name": "+SUM(A1:A2)",
        },
    )
    assert created.status_code == 201
    req_id = created.json()["id"]

    # Cancelar com motivo começando por '@' para validar sanitização do motivo também
    cancelled = client.post(
        f"/api/requests/{req_id}/cancel",
        json={"reason": "@SUM(1,2) teste"},
    )
    assert cancelled.status_code == 200

    export_resp = client.get("/api/requests/export.csv", params={"scope": "mine"})
    assert export_resp.status_code == 200
    csv_text = export_resp.content.decode("utf-8-sig")
    rows = list(csv.reader(io.StringIO(csv_text), delimiter=";"))
    assert len(rows) == 2

    header, data_row = rows[0], rows[1]
    row_by_col = dict(zip(header, data_row, strict=True))

    assert row_by_col["Item"] == "'=cmd|' /C calc'!A0"
    assert row_by_col["Fornecedor"] == "'+SUM(A1:A2)"
    assert row_by_col["Motivo Rejeição/Cancelamento"] == "'@SUM(1,2) teste"
    # Colunas numéricas/monetárias permanecem intactas
    assert row_by_col["Quantidade"] == "2"
    assert row_by_col["Valor Estimado (R$)"] == "125,50"
