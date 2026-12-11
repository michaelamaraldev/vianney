from datetime import date, timedelta
from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.entities import Category, User
from app.seed import run_seed


def _login(client: TestClient, username: str, password: str = "123456") -> dict:
    client.cookies.clear()
    resp = client.post(
        "/api/auth/login",
        json={"username": username, "password": password},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["user"]


def _login_ready_admin(client: TestClient, db_session: Session) -> dict:
    admin = db_session.query(User).filter(User.username == settings.SEED_ADMIN_USERNAME).one()
    admin.must_change_password = False
    db_session.commit()
    return _login(client, settings.SEED_ADMIN_USERNAME, settings.SEED_ADMIN_PASSWORD)


def _get_category_id(db_session: Session, name: str = "Alimentos") -> int:
    cat = db_session.query(Category).filter(Category.name == name).one()
    return cat.id


def test_stock_catalog_crud_and_fefo_withdraw_and_loss_and_adjust(
    client: TestClient,
    db_session: Session,
) -> None:
    run_seed(db_session, with_demo_users=True)
    alimentos_id = _get_category_id(db_session, "Alimentos")

    # Comprador gerencia catálogo e estoque
    _login(client, "ana.compras")

    # 1. Criar item de catálogo
    create_resp = client.post(
        "/api/stock/items",
        json={
            "name": "Leite Integral 1L",
            "category_id": alimentos_id,
            "default_unit": "L",
            "tracks_expiry": True,
            "min_stock_quantity": "10.00",
        },
    )
    assert create_resp.status_code == 201
    item = create_resp.json()
    item_id = item["id"]
    assert item["name"] == "Leite Integral 1L"
    assert item["category_name"] == "Alimentos"
    assert item["is_below_minimum"] is True
    assert Decimal(item["usable_quantity"]) == Decimal("0.00")

    # Duplicado (case-insensitive) -> 409
    dup_resp = client.post(
        "/api/stock/items",
        json={
            "name": "leite integral 1l",
            "category_id": alimentos_id,
            "default_unit": "L",
            "tracks_expiry": True,
        },
    )
    assert dup_resp.status_code == 409

    # PATCH item
    patch_resp = client.patch(
        f"/api/stock/items/{item_id}",
        json={"min_stock_quantity": "8.00"},
    )
    assert patch_resp.status_code == 200
    assert Decimal(patch_resp.json()["min_stock_quantity"]) == Decimal("8.00")

    # Item com tracks_expiry=True exige expiry_date na entrada -> 400
    missing_expiry = client.post(
        "/api/stock/entries",
        json={
            "catalog_item_id": item_id,
            "quantity": "5",
            "source": "INVENTARIO_INICIAL",
        },
    )
    assert missing_expiry.status_code == 400

    today = date.today()
    expired_date = (today - timedelta(days=5)).isoformat()
    soon_date = (today + timedelta(days=10)).isoformat()
    later_date = (today + timedelta(days=60)).isoformat()

    # 2. Dar entrada em 1 lote vencido + 2 lotes com validades distintas (inserindo o mais distante primeiro!)
    lot_expired_resp = client.post(
        "/api/stock/entries",
        json={
            "catalog_item_id": item_id,
            "quantity": "4",
            "expiry_date": expired_date,
            "source": "INVENTARIO_INICIAL",
            "notes": "Lote vencido encontrado",
        },
    )
    assert lot_expired_resp.status_code == 201
    lot_expired_id = lot_expired_resp.json()["id"]
    assert lot_expired_resp.json()["is_expired"] is True

    lot_later_resp = client.post(
        "/api/stock/entries",
        json={
            "catalog_item_id": item_id,
            "quantity": "10",
            "expiry_date": later_date,
            "source": "INVENTARIO_INICIAL",
        },
    )
    assert lot_later_resp.status_code == 201
    lot_later_id = lot_later_resp.json()["id"]

    lot_soon_resp = client.post(
        "/api/stock/entries",
        json={
            "catalog_item_id": item_id,
            "quantity": "6",
            "expiry_date": soon_date,
            "source": "INVENTARIO_INICIAL",
        },
    )
    assert lot_soon_resp.status_code == 201
    lot_soon_id = lot_soon_resp.json()["id"]
    assert lot_soon_resp.json()["is_expiring_soon"] is True

    # Verifica resumo e métricas do item
    summary = client.get("/api/stock/summary").json()
    assert summary["total_items"] == 1
    assert summary["expired_lots_count"] == 1
    assert summary["expiring_30d_count"] == 1
    assert summary["below_minimum_count"] == 0  # usable=16 > min=8

    detail = client.get(f"/api/stock/items/{item_id}").json()
    assert Decimal(detail["total_quantity"]) == Decimal("20.00")
    assert Decimal(detail["usable_quantity"]) == Decimal("16.00")
    assert Decimal(detail["expired_quantity"]) == Decimal("4.00")
    assert Decimal(detail["expiring_soon_quantity"]) == Decimal("6.00")
    assert detail["next_expiry_date"] == expired_date
    # Lotes ordenados FEFO
    assert [lot["id"] for lot in detail["lots"]] == [lot_expired_id, lot_soon_id, lot_later_id]

    # 3. Retirada excedendo saldo utilizável (17 > 16, mesmo com 4 vencidos) -> 400
    insufficient = client.post(
        f"/api/stock/items/{item_id}/withdraw",
        json={"quantity": "17", "reason": "Tentativa acima do utilizável"},
    )
    assert insufficient.status_code == 400

    # 4. Baixa FEFO de 9 unidades: consome 6 do lote_soon e 3 do lote_later, pulando o lote vencido!
    withdraw_resp = client.post(
        f"/api/stock/items/{item_id}/withdraw",
        json={"quantity": "9", "reason": "Consumo semanal da cozinha"},
    )
    assert withdraw_resp.status_code == 200
    w_body = withdraw_resp.json()
    assert Decimal(w_body["withdrawn_quantity"]) == Decimal("9.00")
    assert len(w_body["movements"]) == 2
    assert w_body["movements"][0]["lot_id"] == lot_soon_id
    assert Decimal(w_body["movements"][0]["quantity"]) == Decimal("6.00")
    assert w_body["movements"][0]["movement_type"] == "SAIDA"
    assert w_body["movements"][1]["lot_id"] == lot_later_id
    assert Decimal(w_body["movements"][1]["quantity"]) == Decimal("3.00")
    # Agora usable = 7 <= min (8) -> abaixo do mínimo!
    assert Decimal(w_body["catalog_item"]["usable_quantity"]) == Decimal("7.00")
    assert w_body["catalog_item"]["is_below_minimum"] is True
    assert Decimal(w_body["catalog_item"]["expired_quantity"]) == Decimal("4.00")

    # 5. Perda por vencimento no lote vencido (sem quantity -> zera todo o lote)
    loss_resp = client.post(
        f"/api/stock/lots/{lot_expired_id}/expiry-loss",
        json={"reason": "Descartado após conferência"},
    )
    assert loss_resp.status_code == 200
    assert Decimal(loss_resp.json()["current_quantity"]) == Decimal("0.00")

    # 6. Ajuste manual: motivo obrigatório (<3 chars -> 422)
    bad_adjust = client.post(
        f"/api/stock/lots/{lot_later_id}/adjust",
        json={"new_quantity": "12", "reason": "ok"},
    )
    assert bad_adjust.status_code == 422

    adjust_resp = client.post(
        f"/api/stock/lots/{lot_later_id}/adjust",
        json={"new_quantity": "12", "reason": "Contagem física de inventário"},
    )
    assert adjust_resp.status_code == 200
    assert Decimal(adjust_resp.json()["current_quantity"]) == Decimal("12.00")

    # Histórico global de movimentações
    moves = client.get(f"/api/stock/movements?catalog_item_id={item_id}").json()
    assert moves["total_count"] == 7  # 3 ENTRADA + 2 SAIDA + 1 PERDA_VENCIMENTO + 1 AJUSTE
    types_seen = {m["movement_type"] for m in moves["items"]}
    assert types_seen == {"ENTRADA", "SAIDA", "PERDA_VENCIMENTO", "AJUSTE"}


def test_request_to_stock_integration_duplicate_guard_and_multiple_buyer_quotes(
    client: TestClient,
    db_session: Session,
) -> None:
    run_seed(db_session, with_demo_users=True)
    limpeza_id = _get_category_id(db_session, "Material de Limpeza")

    # Comprador cadastra item de catálogo
    _login(client, "ana.compras")
    item_resp = client.post(
        "/api/stock/items",
        json={
            "name": "Detergente Neutro 500ml",
            "category_id": limpeza_id,
            "default_unit": "un",
            "tracks_expiry": False,
        },
    )
    assert item_resp.status_code == 201
    item_id = item_resp.json()["id"]

    # Solicitante cria pedido vinculado ao catalog_item_id
    _login(client, "maria.silva")
    req_resp = client.post(
        "/api/requests",
        json={
            "category_id": limpeza_id,
            "catalog_item_id": item_id,
            "item_name": "Detergente Neutro 500ml",
            "quantity": "12",
            "unit": "un",
            "urgency": "NORMAL",
        },
    )
    assert req_resp.status_code == 201
    req_data = req_resp.json()
    req_id = req_data["id"]
    assert req_data["catalog_item_id"] == item_id
    assert req_data["stock_entry_registered"] is False

    # Aprovador aprova o pedido
    _login(client, "carlos.coord")
    approve_resp = client.post(f"/api/requests/{req_id}/approve", json={})
    assert approve_resp.status_code == 200
    assert approve_resp.json()["status"] == "APROVADO"

    # Comprador adiciona múltiplas cotações no pedido aprovado
    _login(client, "ana.compras")
    q1 = client.post(
        f"/api/requests/{req_id}/quotes",
        data={
            "quote_type": "COTACAO_COMPRADOR",
            "amount_brl": "42.00",
            "supplier_name": "Atacadão A",
        },
    )
    assert q1.status_code == 201

    q2 = client.post(
        f"/api/requests/{req_id}/quotes",
        data={
            "quote_type": "COTACAO_COMPRADOR",
            "amount_brl": "38.50",
            "supplier_name": "Distribuidora B",
        },
    )
    assert q2.status_code == 201

    detail_with_quotes = client.get(f"/api/requests/{req_id}").json()
    assert len(detail_with_quotes["quotes"]) == 2

    # Marca como comprado
    buy_resp = client.post(
        f"/api/requests/{req_id}/purchase",
        json={"paid_total_brl": "38.50", "supplier_name": "Distribuidora B"},
    )
    assert buy_resp.status_code == 200

    # Dá entrada no estoque vinculada ao pedido
    entry_resp = client.post(
        "/api/stock/entries",
        json={
            "catalog_item_id": item_id,
            "quantity": "12",
            "source": "PEDIDO",
            "request_id": req_id,
        },
    )
    assert entry_resp.status_code == 201
    assert entry_resp.json()["request_id"] == req_id

    # Pedido agora exibe stock_entry_registered=True
    detail_after = client.get(f"/api/requests/{req_id}").json()
    assert detail_after["stock_entry_registered"] is True

    # Segunda entrada para o mesmo request_id -> 409
    dup_entry = client.post(
        "/api/stock/entries",
        json={
            "catalog_item_id": item_id,
            "quantity": "12",
            "source": "PEDIDO",
            "request_id": req_id,
        },
    )
    assert dup_entry.status_code == 409

    # Pedido criado SEM catalog_item_id recebe vínculo automático ao dar entrada no estoque
    _login(client, "maria.silva")
    req2 = client.post(
        "/api/requests",
        json={
            "category_id": limpeza_id,
            "item_name": "Detergente Neutro avulso",
            "quantity": "5",
            "unit": "un",
        },
    ).json()
    assert req2["catalog_item_id"] is None

    _login(client, "ana.compras")
    entry2 = client.post(
        "/api/stock/entries",
        json={
            "catalog_item_id": item_id,
            "quantity": "5",
            "source": "PEDIDO",
            "request_id": req2["id"],
        },
    )
    assert entry2.status_code == 201

    req2_after = client.get(f"/api/requests/{req2['id']}").json()
    assert req2_after["catalog_item_id"] == item_id
    assert req2_after["stock_entry_registered"] is True


def test_stock_rbac_feature_flag_and_csv_anti_injection(
    client: TestClient,
    db_session: Session,
) -> None:
    run_seed(db_session, with_demo_users=True)
    escritorio_id = _get_category_id(db_session, "Material de Escritório")

    # Comprador cria item com nome potencialmente perigoso para CSV Injection
    _login(client, "ana.compras")
    item_resp = client.post(
        "/api/stock/items",
        json={
            "name": "=CMD|' /C calc'!A0",
            "category_id": escritorio_id,
            "default_unit": "un",
            "tracks_expiry": False,
        },
    )
    assert item_resp.status_code == 201
    item_id = item_resp.json()["id"]

    lot_resp = client.post(
        "/api/stock/entries",
        json={
            "catalog_item_id": item_id,
            "quantity": "3",
            "source": "INVENTARIO_INICIAL",
        },
    )
    assert lot_resp.status_code == 201
    lot_id = lot_resp.json()["id"]

    # Exportação CSV por COMPRADOR: UTF-8 BOM, separador ';', anti-injection
    csv_buyer = client.get("/api/stock/export.csv")
    assert csv_buyer.status_code == 200
    assert "text/csv" in csv_buyer.headers["content-type"]
    csv_text = csv_buyer.content.decode("utf-8")
    assert csv_text.startswith("\ufeff")
    assert ";" in csv_text
    assert "'=CMD|' /C calc'!A0" in csv_text

    # Exportação CSV também permitida para APROVADOR
    _login(client, "carlos.coord")
    assert client.get("/api/stock/export.csv").status_code == 200

    # SOLICITANTE consegue ler saldo, mas recebe 403 em escrita e exportação CSV
    _login(client, "maria.silva")
    assert client.get("/api/stock/summary").status_code == 200
    assert client.get("/api/stock/items").status_code == 200
    assert client.get(f"/api/stock/items/{item_id}").status_code == 200
    assert client.get("/api/stock/movements").status_code == 200

    assert client.get("/api/stock/export.csv").status_code == 403
    assert (
        client.post(
            "/api/stock/items",
            json={"name": "Outro Item", "category_id": escritorio_id},
        ).status_code
        == 403
    )
    assert client.patch(f"/api/stock/items/{item_id}", json={"is_active": False}).status_code == 403
    assert (
        client.post(
            "/api/stock/entries",
            json={"catalog_item_id": item_id, "quantity": "1", "source": "INVENTARIO_INICIAL"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/stock/items/{item_id}/withdraw",
            json={"quantity": "1"},
        ).status_code
        == 403
    )
    assert client.post(f"/api/stock/lots/{lot_id}/expiry-loss", json={}).status_code == 403
    assert (
        client.post(
            f"/api/stock/lots/{lot_id}/adjust",
            json={"new_quantity": "2", "reason": "Tentativa não autorizada"},
        ).status_code
        == 403
    )

    # Admin desativa enable_stock -> todas as rotas /api/stock/* retornam 404
    _login_ready_admin(client, db_session)
    disable_resp = client.put(
        "/api/admin/settings",
        json={
            "organization_name": "Associação São João Maria Vianney",
            "require_quote_on_create": "NONE",
            "approval_flow_mode": "SINGLE",
            "enable_departments": False,
            "enable_stock": False,
            "auto_approve_limit_brl": 0.0,
        },
    )
    assert disable_resp.status_code == 200
    assert disable_resp.json()["enable_stock"] is False

    assert client.get("/api/stock/summary").status_code == 404
    assert client.get("/api/stock/items").status_code == 404
    assert client.get(f"/api/stock/items/{item_id}").status_code == 404
    assert client.get("/api/stock/movements").status_code == 404
    assert client.get("/api/stock/export.csv").status_code == 404
    assert (
        client.post(
            "/api/stock/items",
            json={"name": "Bloqueado", "category_id": escritorio_id},
        ).status_code
        == 404
    )
