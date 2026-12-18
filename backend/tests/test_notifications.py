from types import SimpleNamespace
from unittest.mock import MagicMock

from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password
from app.models.entities import Category, User, UserRole
from app.models.enums import RoleEnum
from app.seed import run_seed
from app.services.notifications import send_email_now
from app.services.settings_service import upsert_system_setting


def _create_user(
    db: Session,
    *,
    username: str,
    full_name: str,
    roles: list[RoleEnum],
    email: str | None = None,
    is_active: bool = True,
) -> User:
    user = User(
        username=username,
        full_name=full_name,
        email=email,
        password_hash=hash_password("123456"),
        must_change_password=False,
        is_active=is_active,
        token_version=1,
    )
    user.role_entries = [UserRole(role=r.value) for r in roles]
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def _login(client: TestClient, username: str, password: str = "123456") -> dict:
    client.cookies.clear()
    resp = client.post("/api/auth/login", json={"username": username, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()


def _setup_admin(client: TestClient, db_session: Session) -> None:
    run_seed(db_session, with_demo_users=True)
    admin = db_session.query(User).filter(User.username == settings.SEED_ADMIN_USERNAME).one()
    admin.must_change_password = False
    db_session.commit()
    _login(client, settings.SEED_ADMIN_USERNAME, settings.SEED_ADMIN_PASSWORD)


@pytest.fixture(autouse=True)
def _reset_email_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "BREVO_API_KEY", "")
    monkeypatch.setattr(settings, "RESEND_API_KEY", "")
    monkeypatch.setattr(settings, "SMTP_HOST", "")
    monkeypatch.setattr(settings, "SMTP_PORT", 587)
    monkeypatch.setattr(settings, "SMTP_USER", "")
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "")
    monkeypatch.setattr(settings, "SMTP_USE_TLS", True)
    monkeypatch.setattr(settings, "EMAIL_FROM", "")
    monkeypatch.setattr(settings, "APP_PUBLIC_URL", "")


def test_email_provider_priority(monkeypatch: pytest.MonkeyPatch) -> None:
    assert settings.get_email_provider() == "none"

    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.example.org")
    assert settings.get_email_provider() == "smtp"

    monkeypatch.setattr(settings, "BREVO_API_KEY", "xkeysib-test-123")
    assert settings.get_email_provider() == "brevo"

    monkeypatch.setattr(settings, "RESEND_API_KEY", "re_test_123")
    assert settings.get_email_provider() == "resend"


def test_send_email_now_via_smtp_mock(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.gmail.com")
    monkeypatch.setattr(settings, "SMTP_PORT", 587)
    monkeypatch.setattr(settings, "SMTP_USER", "vianney@gmail.com")
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "app-secret")
    monkeypatch.setattr(settings, "SMTP_USE_TLS", True)
    monkeypatch.setattr(settings, "EMAIL_FROM", "compras@vianney.org.br")

    smtp_instance = MagicMock()
    smtp_cm = MagicMock()
    smtp_cm.__enter__.return_value = smtp_instance
    smtp_factory = MagicMock(return_value=smtp_cm)
    monkeypatch.setattr("app.services.notifications.smtplib.SMTP", smtp_factory)

    provider = send_email_now(
        to_emails=["  Ana@Vianney.org  ", "ana@vianney.org", "", "   ", "carlos@vianney.org"],
        subject="Teste SMTP",
        text_body="Texto simples",
        html_body="<p>Texto HTML</p>",
    )

    assert provider == "smtp"
    smtp_factory.assert_called_once_with("smtp.gmail.com", 587, timeout=10)
    smtp_instance.starttls.assert_called_once()
    smtp_instance.login.assert_called_once_with("vianney@gmail.com", "app-secret")
    smtp_instance.send_message.assert_called_once()

    sent_msg = smtp_instance.send_message.call_args.args[0]
    assert sent_msg["From"] == "compras@vianney.org.br"
    assert sent_msg["To"] == "Ana@Vianney.org, carlos@vianney.org"
    assert sent_msg["Subject"] == "Teste SMTP"


def test_send_email_now_via_brevo_mock(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "BREVO_API_KEY", "xkeysib-live-secret")
    monkeypatch.setattr(settings, "EMAIL_FROM", "Sistema Vianney <compras@gmail.com>")

    mock_post = MagicMock(return_value=SimpleNamespace(status_code=201, text='{"messageId":"<1@brevo>"}'))
    monkeypatch.setattr("app.services.notifications.httpx.post", mock_post)

    provider = send_email_now(
        to_emails=["destino@vianney.org", "DESTINO@vianney.org", ""],
        subject="Teste Brevo",
        text_body="Olá",
        html_body="<p>Olá</p>",
    )

    assert provider == "brevo"
    mock_post.assert_called_once()
    args, kwargs = mock_post.call_args
    assert args[0] == "https://api.brevo.com/v3/smtp/email"
    assert kwargs["headers"]["api-key"] == "xkeysib-live-secret"
    assert kwargs["timeout"] == 10.0
    assert kwargs["json"] == {
        "sender": {"name": "Sistema Vianney", "email": "compras@gmail.com"},
        "to": [{"email": "destino@vianney.org"}],
        "subject": "Teste Brevo",
        "textContent": "Olá",
        "htmlContent": "<p>Olá</p>",
    }

    mock_fail = MagicMock(return_value=SimpleNamespace(status_code=401, text="unauthorized"))
    monkeypatch.setattr("app.services.notifications.httpx.post", mock_fail)
    with pytest.raises(RuntimeError, match="Brevo retornou HTTP 401"):
        send_email_now(
            to_emails=["destino@vianney.org"],
            subject="Falha",
            text_body="x",
            html_body="<p>x</p>",
        )


def test_send_email_now_via_resend_mock(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "RESEND_API_KEY", "re_live_secret")
    monkeypatch.setattr(settings, "EMAIL_FROM", "notificacoes@vianney.org.br")

    mock_post = MagicMock(return_value=SimpleNamespace(status_code=200, text='{"id":"em_1"}'))
    monkeypatch.setattr("app.services.notifications.httpx.post", mock_post)

    provider = send_email_now(
        to_emails=["destino@vianney.org", "DESTINO@vianney.org", ""],
        subject="Teste Resend",
        text_body="Olá",
        html_body="<p>Olá</p>",
    )

    assert provider == "resend"
    mock_post.assert_called_once()
    args, kwargs = mock_post.call_args
    assert args[0] == "https://api.resend.com/emails"
    assert kwargs["headers"]["Authorization"] == "Bearer re_live_secret"
    assert kwargs["timeout"] == 10.0
    assert kwargs["json"] == {
        "from": "notificacoes@vianney.org.br",
        "to": ["destino@vianney.org"],
        "subject": "Teste Resend",
        "text": "Olá",
        "html": "<p>Olá</p>",
    }

    # HTTP error >= 400 raises RuntimeError
    mock_fail = MagicMock(return_value=SimpleNamespace(status_code=422, text="invalid from"))
    monkeypatch.setattr("app.services.notifications.httpx.post", mock_fail)
    with pytest.raises(RuntimeError, match="Resend retornou HTTP 422"):
        send_email_now(
            to_emails=["destino@vianney.org"],
            subject="Falha",
            text_body="x",
            html_body="<p>x</p>",
        )


def test_routing_all_four_workflow_events_and_html_escaping(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    run_seed(db_session, with_demo_users=False)
    category = db_session.query(Category).first()
    assert category is not None

    # Configura modo 2 etapas para exercitar AGUARDANDO_FINANCEIRO e APROVADO
    upsert_system_setting(db_session, "approval_flow_mode", "TWO_STEP_COORD_FIN")
    upsert_system_setting(db_session, "organization_name", 'Vianney <script>alert("org")</script>')
    upsert_system_setting(db_session, "enable_email_notifications", True)
    db_session.commit()

    requester = _create_user(
        db_session,
        username="solicitante.email",
        full_name="Maria Solicitante",
        roles=[RoleEnum.SOLICITANTE],
        email="solicitante@vianney.org",
    )
    _create_user(
        db_session,
        username="coord.email",
        full_name="Carlos Coord",
        roles=[RoleEnum.COORDENACAO],
        email="coord@vianney.org",
    )
    _create_user(
        db_session,
        username="aprov.inativo",
        full_name="Inativo Aprov",
        roles=[RoleEnum.APROVADOR],
        email="inativo@vianney.org",
        is_active=False,
    )
    _create_user(
        db_session,
        username="aprov.sememail",
        full_name="Sem Email",
        roles=[RoleEnum.APROVADOR],
        email=None,
    )
    _create_user(
        db_session,
        username="fin.email",
        full_name="Fernanda Financeiro",
        roles=[RoleEnum.FINANCEIRO],
        email="financeiro@vianney.org",
    )
    _create_user(
        db_session,
        username="comprador.email",
        full_name="Ana Compradora",
        roles=[RoleEnum.COMPRADOR],
        email="compras@vianney.org",
    )

    monkeypatch.setattr(settings, "RESEND_API_KEY", "re_test_key")
    monkeypatch.setattr(settings, "APP_PUBLIC_URL", "https://compras.vianney.org.br")

    sent_emails: list[dict] = []

    def _capture_send(*, to_emails: list[str], subject: str, text_body: str, html_body: str) -> str:
        sent_emails.append(
            {
                "to_emails": to_emails,
                "subject": subject,
                "text_body": text_body,
                "html_body": html_body,
            }
        )
        return "resend"

    monkeypatch.setattr("app.services.notifications.send_email_now", _capture_send)

    # 1) Evento CREATE (urgente + payload XSS para testar escape HTML)
    _login(client, requester.username)
    create_resp = client.post(
        "/api/requests",
        json={
            "category_id": category.id,
            "item_name": 'Leite <b>Integral</b> & "Café"',
            "quantity": 10,
            "unit": "un",
            "urgency": "URGENTE",
            "urgency_reason": "<img src=x onerror=alert(1)>",
            "estimated_total_brl": "120.50",
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    req_id = create_resp.json()["id"]

    assert len(sent_emails) == 1
    ev_create = sent_emails[-1]
    assert ev_create["to_emails"] == ["coord@vianney.org"]
    assert ev_create["subject"].startswith(f"[URGENTE] Novo pedido #{req_id}")
    assert "https://compras.vianney.org.br/para-aprovar" in ev_create["html_body"]
    # Escape HTML obrigatório
    assert "<script>" not in ev_create["html_body"]
    assert "&lt;script&gt;alert(&quot;org&quot;)&lt;/script&gt;" in ev_create["html_body"]
    assert "&lt;b&gt;Integral&lt;/b&gt;" in ev_create["html_body"]
    assert "&lt;img src=x onerror=alert(1)&gt;" in ev_create["html_body"]

    # 2) Evento APPROVE etapa 1 -> AGUARDANDO_FINANCEIRO (notifica FINANCEIRO)
    _login(client, "coord.email")
    approve1 = client.post(f"/api/requests/{req_id}/approve", json={"notes": "Ok coord"})
    assert approve1.status_code == 200, approve1.text
    assert approve1.json()["status"] == "AGUARDANDO_FINANCEIRO"

    assert len(sent_emails) == 2
    ev_fin = sent_emails[-1]
    assert ev_fin["to_emails"] == ["financeiro@vianney.org"]
    assert f"Pedido #{req_id}" in ev_fin["subject"]

    # 3) Evento APPROVE etapa 2 -> APROVADO (notifica solicitante + COMPRADOR)
    _login(client, "fin.email")
    approve2 = client.post(f"/api/requests/{req_id}/approve", json={"notes": "Verba ok"})
    assert approve2.status_code == 200, approve2.text
    assert approve2.json()["status"] == "APROVADO"

    assert len(sent_emails) == 3
    ev_aprov = sent_emails[-1]
    assert set(ev_aprov["to_emails"]) == {"solicitante@vianney.org", "compras@vianney.org"}
    assert f"Pedido #{req_id} aprovado" in ev_aprov["subject"]

    # 4) Compra + DELIVER (notifica solicitante pedindo confirmação de recebimento)
    _login(client, "comprador.email")
    buy_resp = client.post(f"/api/requests/{req_id}/purchase", json={"paid_total_brl": "118.00"})
    assert buy_resp.status_code == 200
    assert len(sent_emails) == 3  # purchase não envia e-mail

    deliver_resp = client.post(f"/api/requests/{req_id}/deliver", json={"notes": "Deixado na recepção"})
    assert deliver_resp.status_code == 200, deliver_resp.text

    assert len(sent_emails) == 4
    ev_deliver = sent_emails[-1]
    assert ev_deliver["to_emails"] == ["solicitante@vianney.org"]
    assert f"Pedido #{req_id} entregue" in ev_deliver["subject"]
    assert "confirmar o recebimento" in ev_deliver["text_body"].lower()

    # 5) Evento REJECT em novo pedido (notifica solicitante com motivo escapado)
    _login(client, requester.username)
    req2 = client.post(
        "/api/requests",
        json={
            "category_id": category.id,
            "item_name": "Caderno Espiral",
            "quantity": 5,
            "unit": "un",
            "urgency": "NORMAL",
        },
    ).json()
    req2_id = req2["id"]
    assert len(sent_emails) == 5
    assert not sent_emails[-1]["subject"].startswith("[URGENTE]")

    _login(client, "coord.email")
    reject_resp = client.post(
        f"/api/requests/{req2_id}/reject",
        json={"reason": "Sem verba <script>x</script> este mês"},
    )
    assert reject_resp.status_code == 200, reject_resp.text

    assert len(sent_emails) == 6
    ev_reject = sent_emails[-1]
    assert ev_reject["to_emails"] == ["solicitante@vianney.org"]
    assert f"Pedido #{req2_id} rejeitado" in ev_reject["subject"]
    assert "Sem verba <script>x</script> este mês" in ev_reject["text_body"]
    assert "&lt;script&gt;x&lt;/script&gt;" in ev_reject["html_body"]
    assert "<script>" not in ev_reject["html_body"]


def test_create_excludes_author_when_other_approvers_exist_but_keeps_if_only_one(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    run_seed(db_session, with_demo_users=False)
    category = db_session.query(Category).first()
    assert category is not None

    approver1 = _create_user(
        db_session,
        username="aprov1",
        full_name="Aprovador Um",
        roles=[RoleEnum.SOLICITANTE, RoleEnum.APROVADOR],
        email="aprov1@vianney.org",
    )

    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.example.org")
    sent_to: list[list[str]] = []
    monkeypatch.setattr(
        "app.services.notifications.send_email_now",
        lambda *, to_emails, subject, text_body, html_body: (sent_to.append(to_emails), "smtp")[1],
    )

    # Apenas aprov1 existe -> ele mesmo recebe como único aprovador
    _login(client, approver1.username)
    r1 = client.post(
        "/api/requests",
        json={"category_id": category.id, "item_name": "Caneta", "quantity": 2, "unit": "un"},
    )
    assert r1.status_code == 201
    assert sent_to == [["aprov1@vianney.org"]]

    # Agora existe aprov2 -> aprov1 (autor) é excluído
    _create_user(
        db_session,
        username="aprov2",
        full_name="Aprovador Dois",
        roles=[RoleEnum.APROVADOR],
        email="aprov2@vianney.org",
    )
    r2 = client.post(
        "/api/requests",
        json={"category_id": category.id, "item_name": "Lápis", "quantity": 3, "unit": "un"},
    )
    assert r2.status_code == 201
    assert sent_to[-1] == ["aprov2@vianney.org"]


def test_noop_when_disabled_or_unconfigured_and_safe_on_provider_error(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    run_seed(db_session, with_demo_users=False)
    category = db_session.query(Category).first()
    assert category is not None

    requester = _create_user(
        db_session,
        username="req.noop",
        full_name="Solicitante Noop",
        roles=[RoleEnum.SOLICITANTE],
        email="req@vianney.org",
    )
    _create_user(
        db_session,
        username="aprov.noop",
        full_name="Aprovador Noop",
        roles=[RoleEnum.APROVADOR],
        email="aprov@vianney.org",
    )

    mock_send = MagicMock(return_value="smtp")
    monkeypatch.setattr("app.services.notifications.send_email_now", mock_send)

    # 1) Sem credenciais configuradas -> no-op
    _login(client, requester.username)
    resp1 = client.post(
        "/api/requests",
        json={"category_id": category.id, "item_name": "Papel A4", "quantity": 1, "unit": "resma"},
    )
    assert resp1.status_code == 201
    mock_send.assert_not_called()

    # 2) Credenciais configuradas, mas enable_email_notifications=False -> no-op
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.example.org")
    upsert_system_setting(db_session, "enable_email_notifications", False)
    db_session.commit()

    resp2 = client.post(
        "/api/requests",
        json={"category_id": category.id, "item_name": "Grampeador", "quantity": 1, "unit": "un"},
    )
    assert resp2.status_code == 201
    mock_send.assert_not_called()

    # 3) Ativado + falha no provedor -> nunca quebra a rota de pedido (retorna 201)
    upsert_system_setting(db_session, "enable_email_notifications", True)
    db_session.commit()
    mock_fail = MagicMock(side_effect=OSError("SMTP unreachable"))
    monkeypatch.setattr("app.services.notifications.send_email_now", mock_fail)

    resp3 = client.post(
        "/api/requests",
        json={"category_id": category.id, "item_name": "Clips", "quantity": 2, "unit": "cx"},
    )
    assert resp3.status_code == 201
    mock_fail.assert_called_once()


def test_admin_settings_email_fields(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _setup_admin(client, db_session)

    # GET /api/admin/settings sem provedor configurado
    get_resp = client.get("/api/admin/settings")
    assert get_resp.status_code == 200
    body = get_resp.json()
    assert body["enable_email_notifications"] is True
    assert body["email_provider"] == "none"
    assert body["email_provider_configured"] is False

    # GET /api/auth/me também expõe enable_email_notifications
    me_resp = client.get("/api/auth/me")
    assert me_resp.status_code == 200
    assert me_resp.json()["settings"]["enable_email_notifications"] is True

    # PUT /api/admin/settings permite alternar enable_email_notifications
    put_resp = client.put(
        "/api/admin/settings",
        json={
            "organization_name": body["organization_name"],
            "require_quote_on_create": body["require_quote_on_create"],
            "approval_flow_mode": body["approval_flow_mode"],
            "enable_departments": body["enable_departments"],
            "enable_stock": body["enable_stock"],
            "enable_email_notifications": False,
            "auto_approve_limit_brl": body["auto_approve_limit_brl"],
        },
    )
    assert put_resp.status_code == 200
    assert put_resp.json()["enable_email_notifications"] is False
    assert put_resp.json()["email_provider"] == "none"
    assert put_resp.json()["email_provider_configured"] is False

    # Com Brevo configurado -> expõe provedor ativo
    monkeypatch.setattr(settings, "BREVO_API_KEY", "xkeysib-test-abc")
    get_brevo = client.get("/api/admin/settings").json()
    assert get_brevo["email_provider"] == "brevo"
    assert get_brevo["email_provider_configured"] is True

    # Com Resend configurado -> Resend tem prioridade
    monkeypatch.setattr(settings, "RESEND_API_KEY", "re_test_abc")
    get_configured = client.get("/api/admin/settings").json()
    assert get_configured["email_provider"] == "resend"
    assert get_configured["email_provider_configured"] is True
