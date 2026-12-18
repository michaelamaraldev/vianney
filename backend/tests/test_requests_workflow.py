from decimal import Decimal
from pathlib import Path

from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password
from app.models.entities import Category, User, UserRole
from app.models.enums import RoleEnum
from app.seed import run_seed
from app.services.settings_service import upsert_system_setting


def _login(client: TestClient, username: str, password: str = "123456") -> dict:
    resp = client.post(
        "/api/auth/login",
        json={"username": username, "password": password},
    )
    assert resp.status_code == 200, f"Login falhou para {username}: {resp.text}"
    return resp.json()


def _get_first_category_id(db_session: Session) -> int:
    category = db_session.query(Category).filter(Category.is_active.is_(True)).order_by(Category.id.asc()).first()
    assert category is not None
    return category.id


def _create_user(
    db_session: Session,
    *,
    username: str,
    full_name: str,
    roles: list[RoleEnum],
    password: str = "123456",
) -> User:
    user = User(
        username=username,
        full_name=full_name,
        password_hash=hash_password(password),
        must_change_password=False,
        is_active=True,
    )
    db_session.add(user)
    db_session.flush()
    for role in roles:
        db_session.add(UserRole(user_id=user.id, role=role.value))
    db_session.commit()
    db_session.refresh(user)
    return user


def test_happy_path_full_lifecycle(client: TestClient, db_session: Session) -> None:
    run_seed(db_session, with_demo_users=True)
    cat_id = _get_first_category_id(db_session)

    # 1. Maria (SOLICITANTE) cria o pedido
    _login(client, "maria.silva")
    create_resp = client.post(
        "/api/requests",
        json={
            "category_id": cat_id,
            "item_name": "Papel Sulfite A4",
            "item_details": "Pacote com 500 folhas 75g",
            "quantity": "5",
            "unit": "resma",
            "urgency": "NORMAL",
            "estimated_total_brl": "120.50",
            "supplier_name": "Papelaria Central",
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    created = create_resp.json()
    req_id = created["id"]
    assert created["status"] == "AGUARDANDO_APROVACAO"
    assert created["requester"]["username"] == "maria.silva"
    assert Decimal(str(created["estimated_total_brl"])) == Decimal("120.50")

    # 2. Carlos (APROVADOR) vê na fila to_approve e aprova
    _login(client, "carlos.coord")
    queue_approve = client.get("/api/requests", params={"scope": "to_approve"})
    assert queue_approve.status_code == 200
    assert any(item["id"] == req_id for item in queue_approve.json()["items"])

    approve_resp = client.post(
        f"/api/requests/{req_id}/approve",
        json={"notes": "Aprovado para compra imediata"},
    )
    assert approve_resp.status_code == 200, approve_resp.text
    assert approve_resp.json()["status"] == "APROVADO"
    assert len(approve_resp.json()["approvals"]) == 1
    assert approve_resp.json()["approvals"][0]["decision"] == "APPROVED"

    # 3. Ana (COMPRADOR) vê na fila to_buy e registra a compra
    _login(client, "ana.compras")
    queue_buy = client.get("/api/requests", params={"scope": "to_buy"})
    assert queue_buy.status_code == 200
    assert any(item["id"] == req_id for item in queue_buy.json()["items"])

    purchase_resp = client.post(
        f"/api/requests/{req_id}/purchase",
        json={
            "paid_total_brl": "118.50",
            "supplier_name": "Papelaria Vianney Ltda",
            "notes": "Compra concluída com desconto - NF 4521",
        },
    )
    assert purchase_resp.status_code == 200, purchase_resp.text
    purchased = purchase_resp.json()
    assert purchased["status"] == "COMPRADO"
    assert Decimal(str(purchased["paid_total_brl"])) == Decimal("118.50")
    assert purchased["supplier_name"] == "Papelaria Vianney Ltda"
    assert purchased["purchased_at"] is not None

    # 4. Ana (COMPRADOR) marca entrega
    deliver_resp = client.post(
        f"/api/requests/{req_id}/deliver",
        json={"notes": "Entregue na sala da coordenação pedagógica"},
    )
    assert deliver_resp.status_code == 200, deliver_resp.text
    delivered = deliver_resp.json()
    assert delivered["status"] == "ENTREGUE_AGUARDANDO_CONFIRMACAO"
    assert delivered["delivered_at"] is not None

    # 5. Maria (SOLICITANTE) confirma recebimento
    _login(client, "maria.silva")
    confirm_resp = client.post(f"/api/requests/{req_id}/confirm-receipt", json={})
    assert confirm_resp.status_code == 200, confirm_resp.text
    concluded = confirm_resp.json()
    assert concluded["status"] == "CONCLUIDO"
    assert concluded["received_confirmed_at"] is not None

    # 6. Verifica eventos esperados na timeline
    event_types = [ev["event_type"] for ev in concluded["timeline_events"]]
    for expected_event in ("CREATED", "APPROVED", "PURCHASED", "DELIVERED", "CONFIRMED"):
        assert expected_event in event_types, f"Evento {expected_event} ausente na timeline: {event_types}"


def test_mandatory_validations(client: TestClient, db_session: Session) -> None:
    run_seed(db_session, with_demo_users=True)
    cat_id = _get_first_category_id(db_session)

    _login(client, "maria.silva")

    # URGENTE sem urgency_reason -> 422
    resp_no_reason = client.post(
        "/api/requests",
        json={
            "category_id": cat_id,
            "item_name": "Álcool em Gel",
            "quantity": "2",
            "unit": "L",
            "urgency": "URGENTE",
        },
    )
    assert resp_no_reason.status_code == 422

    # URGENTE com urgency_reason < 10 caracteres -> 422
    resp_short_reason = client.post(
        "/api/requests",
        json={
            "category_id": cat_id,
            "item_name": "Álcool em Gel",
            "quantity": "2",
            "unit": "L",
            "urgency": "URGENTE",
            "urgency_reason": "acabou",
        },
    )
    assert resp_short_reason.status_code == 422

    # Quantidade <= 0 -> 422
    for bad_qty in ("0", "-3"):
        resp_qty = client.post(
            "/api/requests",
            json={
                "category_id": cat_id,
                "item_name": "Caneta Azul",
                "quantity": bad_qty,
                "unit": "un",
            },
        )
        assert resp_qty.status_code == 422

    # Cria pedido válido para testar rejeição sem motivo
    valid_resp = client.post(
        "/api/requests",
        json={
            "category_id": cat_id,
            "item_name": "Caderno Brochura",
            "quantity": "10",
            "unit": "un",
            "estimated_total_brl": "90.00",
        },
    )
    assert valid_resp.status_code == 201
    req_id = valid_resp.json()["id"]

    # Rejeição sem reason -> 422
    _login(client, "carlos.coord")
    reject_missing = client.post(f"/api/requests/{req_id}/reject", json={})
    assert reject_missing.status_code == 422

    reject_short = client.post(f"/api/requests/{req_id}/reject", json={"reason": "no"})
    assert reject_short.status_code == 422

    # Rejeição com motivo válido -> 200 REJEITADO
    reject_ok = client.post(
        f"/api/requests/{req_id}/reject",
        json={"reason": "Já temos estoque suficiente no almoxarifado."},
    )
    assert reject_ok.status_code == 200
    assert reject_ok.json()["status"] == "REJEITADO"
    assert "estoque" in (reject_ok.json()["cancellation_or_rejection_reason"] or "").lower()


def test_solicitante_isolation(client: TestClient, db_session: Session) -> None:
    run_seed(db_session, with_demo_users=True)
    cat_id = _get_first_category_id(db_session)

    # Ana cria um pedido dela
    _login(client, "ana.compras")
    ana_req = client.post(
        "/api/requests",
        json={
            "category_id": cat_id,
            "item_name": "Toner Impressora Secretaria",
            "quantity": "1",
            "unit": "un",
            "estimated_total_brl": "250.00",
        },
    )
    assert ana_req.status_code == 201
    ana_req_id = ana_req.json()["id"]

    # Maria cria um pedido dela
    _login(client, "maria.silva")
    maria_req = client.post(
        "/api/requests",
        json={
            "category_id": cat_id,
            "item_name": "Lápis de Cor 24 Cores",
            "quantity": "4",
            "unit": "cx",
            "estimated_total_brl": "64.00",
        },
    )
    assert maria_req.status_code == 201
    maria_req_id = maria_req.json()["id"]

    # Maria tentando listar scope=all deve ver APENAS o seu próprio pedido
    list_all = client.get("/api/requests", params={"scope": "all"})
    assert list_all.status_code == 200
    body = list_all.json()
    returned_ids = [item["id"] for item in body["items"]]
    assert returned_ids == [maria_req_id]
    assert body["total_count"] == 1

    # Maria tentando acessar detalhe do pedido de Ana -> 403
    forbidden = client.get(f"/api/requests/{ana_req_id}")
    assert forbidden.status_code == 403


def test_two_step_approval_flow_mode(client: TestClient, db_session: Session) -> None:
    run_seed(db_session, with_demo_users=True)
    upsert_system_setting(db_session, "approval_flow_mode", "TWO_STEP_COORD_FIN")
    _create_user(
        db_session,
        username="paulo.fin",
        full_name="Paulo Financeiro",
        roles=[RoleEnum.FINANCEIRO],
    )
    cat_id = _get_first_category_id(db_session)

    # Maria cria pedido
    _login(client, "maria.silva")
    created = client.post(
        "/api/requests",
        json={
            "category_id": cat_id,
            "item_name": "Projetor Multimídia",
            "quantity": "1",
            "unit": "un",
            "estimated_total_brl": "1800.00",
        },
    )
    assert created.status_code == 201
    req_id = created.json()["id"]
    assert created.json()["status"] == "AGUARDANDO_APROVACAO"

    # Financeiro NÃO pode aprovar a 1ª etapa (Coordenação)
    _login(client, "paulo.fin")
    fin_step1 = client.post(f"/api/requests/{req_id}/approve", json={"notes": "Tentativa etapa 1"})
    assert fin_step1.status_code == 403

    # Carlos (Coordenação/Aprovador) aprova 1ª etapa -> AGUARDANDO_FINANCEIRO
    _login(client, "carlos.coord")
    step1 = client.post(f"/api/requests/{req_id}/approve", json={"notes": "OK Coordenação"})
    assert step1.status_code == 200, step1.text
    assert step1.json()["status"] == "AGUARDANDO_FINANCEIRO"

    # Carlos NÃO pode aprovar a 2ª etapa (Financeiro)
    coord_step2 = client.post(f"/api/requests/{req_id}/approve", json={"notes": "Tentativa etapa 2"})
    assert coord_step2.status_code == 403

    # Paulo (FINANCEIRO) aprova 2ª etapa -> APROVADO
    _login(client, "paulo.fin")
    step2 = client.post(f"/api/requests/{req_id}/approve", json={"notes": "Verba liberada"})
    assert step2.status_code == 200, step2.text
    assert step2.json()["status"] == "APROVADO"
    assert len(step2.json()["approvals"]) == 2


def test_auto_approve_limit_brl(client: TestClient, db_session: Session) -> None:
    run_seed(db_session, with_demo_users=True)
    upsert_system_setting(db_session, "auto_approve_limit_brl", 100.0)
    db_session.commit()
    cat_id = _get_first_category_id(db_session)

    _login(client, "maria.silva")

    # Pedido de R$ 80,00 (<= 100.0) nasce APROVADO
    small_resp = client.post(
        "/api/requests",
        json={
            "category_id": cat_id,
            "item_name": "Cola Branca Escolar",
            "quantity": "4",
            "unit": "un",
            "estimated_total_brl": "80.00",
        },
    )
    assert small_resp.status_code == 201, small_resp.text
    small_data = small_resp.json()
    assert small_data["status"] == "APROVADO"
    events = [ev["event_type"] for ev in small_data["timeline_events"]]
    assert "CREATED" in events
    assert "APPROVED" in events

    # Pedido de R$ 150,00 (> 100.0) nasce AGUARDANDO_APROVACAO
    large_resp = client.post(
        "/api/requests",
        json={
            "category_id": cat_id,
            "item_name": "Cadeira Infantil",
            "quantity": "2",
            "unit": "un",
            "estimated_total_brl": "150.00",
        },
    )
    assert large_resp.status_code == 201, large_resp.text
    assert large_resp.json()["status"] == "AGUARDANDO_APROVACAO"


def test_quote_upload_and_authenticated_download(
    client: TestClient,
    db_session: Session,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "LOCAL_UPLOAD_DIR", str(tmp_path / "uploads"))
    run_seed(db_session, with_demo_users=True)
    cat_id = _get_first_category_id(db_session)

    _login(client, "maria.silva")
    created = client.post(
        "/api/requests",
        json={
            "category_id": cat_id,
            "item_name": "Detergente Neutro",
            "quantity": "12",
            "unit": "un",
            "estimated_total_brl": "48.00",
        },
    )
    assert created.status_code == 201
    req_id = created.json()["id"]

    # Upload de PDF válido
    pdf_bytes = b"%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"
    upload_ok = client.post(
        f"/api/requests/{req_id}/quotes",
        data={
            "quote_type": "ESTIMATIVA_SOLICITANTE",
            "amount_brl": "45.90",
            "supplier_name": "Atacadão Limpeza",
            "notes": "Orçamento em PDF",
        },
        files={"file": ("orcamento_limpeza.pdf", pdf_bytes, "application/pdf")},
    )
    assert upload_ok.status_code in (200, 201), upload_ok.text
    quote_data = upload_ok.json()
    quote_id = quote_data["id"]
    assert quote_data["file_original_name"] == "orcamento_limpeza.pdf"

    # Upload de EXE disfarçado de PDF -> bloqueado (400)
    fake_pdf = b"MZ\x90\x00\x03\x00\x00\x00executavel_malicioso"
    upload_bad = client.post(
        f"/api/requests/{req_id}/quotes",
        data={
            "quote_type": "ESTIMATIVA_SOLICITANTE",
            "amount_brl": "45.90",
        },
        files={"file": ("falso.pdf", fake_pdf, "application/pdf")},
    )
    assert upload_bad.status_code == 400

    # Download autenticado devolve os bytes originais
    download_resp = client.get(f"/api/requests/{req_id}/quotes/{quote_id}/file")
    assert download_resp.status_code == 200
    assert download_resp.content == pdf_bytes
    assert "application/pdf" in download_resp.headers.get("content-type", "")

    # Sem autenticação -> 401
    client.post("/api/auth/logout")
    unauth_download = client.get(f"/api/requests/{req_id}/quotes/{quote_id}/file")
    assert unauth_download.status_code == 401


def test_cancellation_and_assisted_receipt_confirmation(
    client: TestClient,
    db_session: Session,
) -> None:
    run_seed(db_session, with_demo_users=True)
    cat_id = _get_first_category_id(db_session)

    # 1. Cancelamento pelo solicitante em AGUARDANDO_APROVACAO -> permitido
    _login(client, "maria.silva")
    req_a = client.post(
        "/api/requests",
        json={
            "category_id": cat_id,
            "item_name": "Fita Crepe",
            "quantity": "3",
            "unit": "un",
            "estimated_total_brl": "25.00",
        },
    )
    assert req_a.status_code == 201
    req_a_id = req_a.json()["id"]

    cancel_ok = client.post(
        f"/api/requests/{req_a_id}/cancel",
        json={"reason": "Encontrei rolos sobrando no armário"},
    )
    assert cancel_ok.status_code == 200, cancel_ok.text
    assert cancel_ok.json()["status"] == "CANCELADO"

    # 2. Cancelamento pelo solicitante após APROVADO -> negado
    req_b = client.post(
        "/api/requests",
        json={
            "category_id": cat_id,
            "item_name": "Sabonete Líquido 5L",
            "quantity": "2",
            "unit": "un",
            "estimated_total_brl": "70.00",
        },
    )
    assert req_b.status_code == 201
    req_b_id = req_b.json()["id"]

    _login(client, "carlos.coord")
    assert client.post(f"/api/requests/{req_b_id}/approve", json={}).status_code == 200

    _login(client, "maria.silva")
    cancel_denied = client.post(
        f"/api/requests/{req_b_id}/cancel",
        json={"reason": "Mudei de ideia depois de aprovado"},
    )
    assert cancel_denied.status_code in (400, 403, 409)

    # 3. Baixa assistida por COMPRADOR exige assisted_note
    _login(client, "ana.compras")
    assert (
        client.post(
            f"/api/requests/{req_b_id}/purchase",
            json={"paid_total_brl": "68.00", "supplier_name": "Distribuidora Higiene"},
        ).status_code
        == 200
    )
    assert client.post(f"/api/requests/{req_b_id}/deliver", json={}).status_code == 200

    # Sem assisted_note -> falha
    assisted_no_note = client.post(f"/api/requests/{req_b_id}/confirm-receipt", json={})
    assert assisted_no_note.status_code in (400, 422)

    # Com assisted_note -> sucesso (CONCLUIDO)
    assisted_ok = client.post(
        f"/api/requests/{req_b_id}/confirm-receipt",
        json={"assisted_note": "Maria confirmou recebimento presencialmente na secretaria"},
    )
    assert assisted_ok.status_code == 200, assisted_ok.text
    assert assisted_ok.json()["status"] == "CONCLUIDO"


def test_export_csv_ptbr_format(client: TestClient, db_session: Session) -> None:
    run_seed(db_session, with_demo_users=True)
    cat_id = _get_first_category_id(db_session)

    _login(client, "maria.silva")
    created = client.post(
        "/api/requests",
        json={
            "category_id": cat_id,
            "item_name": "Arroz Tipo 1 5kg",
            "quantity": "10",
            "unit": "pct",
            "estimated_total_brl": "289.90",
            "supplier_name": "Supermercado Esperança",
        },
    )
    assert created.status_code == 201
    req_id = created.json()["id"]

    _login(client, "carlos.coord")
    assert client.post(f"/api/requests/{req_id}/approve", json={}).status_code == 200

    _login(client, "ana.compras")
    assert (
        client.post(
            f"/api/requests/{req_id}/purchase",
            json={"paid_total_brl": "275.50", "supplier_name": "Atacadão Alimentos"},
        ).status_code
        == 200
    )

    csv_resp = client.get("/api/requests/export.csv", params={"scope": "all"})
    assert csv_resp.status_code == 200, csv_resp.text
    assert "text/csv" in csv_resp.headers.get("content-type", "")
    assert csv_resp.content.startswith(b"\xef\xbb\xbf"), "CSV deve iniciar com UTF-8 BOM"

    decoded = csv_resp.content.decode("utf-8")
    assert decoded.startswith("\ufeff")
    lines = [line for line in decoded.lstrip("\ufeff").splitlines() if line.strip()]
    assert len(lines) >= 2
    assert ";" in lines[0]
    assert ";" in lines[1]
    assert "Arroz Tipo 1 5kg" in decoded
    assert "289,90" in decoded
    assert "275,50" in decoded


def test_edit_request_while_awaiting_approval(client: TestClient, db_session: Session) -> None:
    run_seed(db_session, with_demo_users=True)
    cat_id = _get_first_category_id(db_session)
    _create_user(
        db_session,
        username="joao.educador",
        full_name="João Educador",
        roles=[RoleEnum.SOLICITANTE],
    )
    _create_user(
        db_session,
        username="chefe.admin",
        full_name="Admin Teste",
        roles=[RoleEnum.ADMIN],
    )

    _login(client, "maria.silva")
    created = client.post(
        "/api/requests",
        json={
            "category_id": cat_id,
            "item_name": "Lápis Preto HB",
            "quantity": "10",
            "unit": "un",
            "estimated_total_brl": "20.00",
        },
    )
    assert created.status_code == 201
    req_id = created.json()["id"]

    # Outro solicitante não pode editar -> 403
    _login(client, "joao.educador")
    forbidden_edit = client.patch(
        f"/api/requests/{req_id}",
        json={
            "category_id": cat_id,
            "item_name": "Tentativa indevida",
            "quantity": "10",
            "unit": "un",
        },
    )
    assert forbidden_edit.status_code == 403

    # URL maliciosa -> 422
    _login(client, "maria.silva")
    bad_url = client.patch(
        f"/api/requests/{req_id}",
        json={
            "category_id": cat_id,
            "item_name": "Lápis Preto HB",
            "quantity": "10",
            "unit": "un",
            "suggestion_url": "javascript:alert(1)",
        },
    )
    assert bad_url.status_code == 422

    # Solicitante dona edita enquanto AGUARDANDO_APROVACAO -> 200 + evento UPDATED
    owner_edit = client.patch(
        f"/api/requests/{req_id}",
        json={
            "category_id": cat_id,
            "item_name": "Lápis Preto Nº 2",
            "quantity": "20",
            "unit": "un",
            "estimated_total_brl": "38.50",
            "supplier_name": "Papelaria da Esquina",
        },
    )
    assert owner_edit.status_code == 200, owner_edit.text
    edited = owner_edit.json()
    assert edited["item_name"] == "Lápis Preto Nº 2"
    assert Decimal(str(edited["quantity"])) == Decimal("20")
    assert Decimal(str(edited["estimated_total_brl"])) == Decimal("38.50")
    assert any(ev["event_type"] == "UPDATED" for ev in edited["timeline_events"])

    # Admin também pode editar enquanto AGUARDANDO_APROVACAO
    _login(client, "chefe.admin")
    admin_edit = client.patch(
        f"/api/requests/{req_id}",
        json={
            "category_id": cat_id,
            "item_name": "Lápis Preto Nº 2",
            "quantity": "20",
            "unit": "un",
            "estimated_total_brl": "38.50",
            "supplier_name": "Papelaria da Esquina",
            "item_details": "Caixa fechada com apontador",
        },
    )
    assert admin_edit.status_code == 200, admin_edit.text
    assert admin_edit.json()["item_details"] == "Caixa fechada com apontador"

    # Após aprovado, ninguém pode editar -> 400
    _login(client, "carlos.coord")
    assert client.post(f"/api/requests/{req_id}/approve", json={}).status_code == 200

    _login(client, "maria.silva")
    after_approve = client.patch(
        f"/api/requests/{req_id}",
        json={
            "category_id": cat_id,
            "item_name": "Mudança tardia",
            "quantity": "20",
            "unit": "un",
        },
    )
    assert after_approve.status_code == 400


def test_request_timeline_comments_and_restrictions(client: TestClient, db_session: Session) -> None:
    run_seed(db_session, with_demo_users=True)
    cat_id = _get_first_category_id(db_session)
    _create_user(
        db_session,
        username="joao.educador",
        full_name="João Educador",
        roles=[RoleEnum.SOLICITANTE],
    )

    _login(client, "maria.silva")
    created = client.post(
        "/api/requests",
        json={
            "category_id": cat_id,
            "item_name": "Cartolina Branca",
            "quantity": "30",
            "unit": "un",
            "estimated_total_brl": "45.00",
        },
    )
    assert created.status_code == 201
    req_id = created.json()["id"]

    # Solicitante envia recado -> 201 + evento COMMENT
    c1 = client.post(
        f"/api/requests/{req_id}/comments",
        json={"comment": "Se não tiver branca, pode ser creme."},
    )
    assert c1.status_code == 201, c1.text
    assert any(
        ev["event_type"] == "COMMENT" and "creme" in ev["message"]
        for ev in c1.json()["timeline_events"]
    )

    # Outro solicitante não vê nem comenta -> 403
    _login(client, "joao.educador")
    c_forbidden = client.post(
        f"/api/requests/{req_id}/comments",
        json={"comment": "Comentário indevido"},
    )
    assert c_forbidden.status_code == 403

    # Comprador pode comentar
    _login(client, "ana.compras")
    c2 = client.post(
        f"/api/requests/{req_id}/comments",
        json={"comment": "Anotado! Vou verificar na loja amanhã."},
    )
    assert c2.status_code == 201, c2.text
    comment_events = [ev for ev in c2.json()["timeline_events"] if ev["event_type"] == "COMMENT"]
    assert len(comment_events) == 2

    # Após cancelado, não permite novos recados -> 400
    _login(client, "maria.silva")
    assert (
        client.post(
            f"/api/requests/{req_id}/cancel",
            json={"reason": "Achamos cartolinas na sala 3"},
        ).status_code
        == 200
    )
    c_closed = client.post(
        f"/api/requests/{req_id}/comments",
        json={"comment": "Recado após cancelamento"},
    )
    assert c_closed.status_code == 400


def test_exclude_inactive_filter_and_permanent_deletion(
    client: TestClient,
    db_session: Session,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    upload_dir = tmp_path / "uploads"
    monkeypatch.setattr(settings, "LOCAL_UPLOAD_DIR", str(upload_dir))
    run_seed(db_session, with_demo_users=True)
    cat_id = _get_first_category_id(db_session)
    _create_user(
        db_session,
        username="chefe.admin",
        full_name="Admin Teste",
        roles=[RoleEnum.ADMIN],
    )

    _login(client, "maria.silva")

    # Pedido 1: ficará AGUARDANDO_APROVACAO (ativo)
    r_active = client.post(
        "/api/requests",
        json={
            "category_id": cat_id,
            "item_name": "Item Ativo",
            "quantity": "1",
            "unit": "un",
            "estimated_total_brl": "100.00",
        },
    ).json()["id"]

    # Pedido 2: será CANCELADO com anexo PDF
    r_cancelled = client.post(
        "/api/requests",
        json={
            "category_id": cat_id,
            "item_name": "Item Cancelado",
            "quantity": "2",
            "unit": "un",
            "estimated_total_brl": "50.00",
        },
    ).json()["id"]

    pdf_bytes = b"%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"
    up1 = client.post(
        f"/api/requests/{r_cancelled}/quotes",
        data={"quote_type": "ESTIMATIVA_SOLICITANTE"},
        files={"file": ("cancelado.pdf", pdf_bytes, "application/pdf")},
    )
    assert up1.status_code == 201
    assert (
        client.post(
            f"/api/requests/{r_cancelled}/cancel",
            json={"reason": "Pedido criado em duplicidade"},
        ).status_code
        == 200
    )

    # Pedido 3: será REJEITADO com anexo PDF
    r_rejected = client.post(
        "/api/requests",
        json={
            "category_id": cat_id,
            "item_name": "Item Rejeitado",
            "quantity": "3",
            "unit": "un",
            "estimated_total_brl": "75.00",
        },
    ).json()["id"]
    up2 = client.post(
        f"/api/requests/{r_rejected}/quotes",
        data={"quote_type": "ESTIMATIVA_SOLICITANTE"},
        files={"file": ("rejeitado.pdf", pdf_bytes, "application/pdf")},
    )
    assert up2.status_code == 201

    _login(client, "carlos.coord")
    assert (
        client.post(
            f"/api/requests/{r_rejected}/reject",
            json={"reason": "Fora do orçamento deste mês"},
        ).status_code
        == 200
    )

    # Filtro exclude_inactive=true oculta CANCELADO e REJEITADO na listagem e no CSV
    list_all = client.get("/api/requests", params={"scope": "all"})
    assert list_all.status_code == 200
    assert list_all.json()["total_count"] == 3

    list_active = client.get("/api/requests", params={"scope": "all", "exclude_inactive": "true"})
    assert list_active.status_code == 200
    assert [it["id"] for it in list_active.json()["items"]] == [r_active]
    assert Decimal(str(list_active.json()["total_estimated_brl"])) == Decimal("100.00")

    # Status explícito CANCELADO tem precedência sobre exclude_inactive=true
    list_only_cancelled = client.get(
        "/api/requests",
        params={"scope": "all", "status": "CANCELADO", "exclude_inactive": "true"},
    )
    assert list_only_cancelled.status_code == 200
    assert [it["id"] for it in list_only_cancelled.json()["items"]] == [r_cancelled]

    csv_active = client.get(
        "/api/requests/export.csv",
        params={"scope": "all", "exclude_inactive": "true"},
    )
    assert csv_active.status_code == 200
    csv_text = csv_active.content.decode("utf-8")
    assert "Item Ativo" in csv_text
    assert "Item Cancelado" not in csv_text
    assert "Item Rejeitado" not in csv_text

    # Não-admin não pode excluir nem limpar -> 403
    assert client.delete(f"/api/requests/{r_cancelled}").status_code == 403
    assert client.post("/api/requests/cleanup-inactive").status_code == 403

    # Admin não pode excluir pedido ativo -> 400
    _login(client, "chefe.admin")
    assert client.delete(f"/api/requests/{r_active}").status_code == 400

    # Confirma que os 2 arquivos existem em disco antes da exclusão
    stored_files_before = list(upload_dir.rglob("*.pdf"))
    assert len(stored_files_before) == 2

    # Admin exclui individualmente o pedido CANCELADO + remove arquivo do disco
    del_one = client.delete(f"/api/requests/{r_cancelled}")
    assert del_one.status_code == 200, del_one.text
    assert del_one.json() == {"deleted_id": r_cancelled, "deleted_files": 1}
    assert client.get(f"/api/requests/{r_cancelled}").status_code == 404
    assert len(list(upload_dir.rglob("*.pdf"))) == 1

    # Admin executa limpeza em lote -> remove o REJEITADO + arquivo restante, preservando o ativo
    cleanup = client.post("/api/requests/cleanup-inactive")
    assert cleanup.status_code == 200, cleanup.text
    assert cleanup.json() == {"deleted_count": 1, "deleted_files": 1}
    assert len(list(upload_dir.rglob("*.pdf"))) == 0

    remaining = client.get("/api/requests", params={"scope": "all"}).json()
    assert [it["id"] for it in remaining["items"]] == [r_active]

