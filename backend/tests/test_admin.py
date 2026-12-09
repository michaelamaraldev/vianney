from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.entities import User
from app.seed import run_seed


def _login_as_ready_admin(client: TestClient, db_session: Session) -> dict:
    run_seed(db_session, with_demo_users=True)
    # Desbloqueia must_change_password do admin inicial para os testes de /api/admin
    admin = db_session.query(User).filter(User.username == settings.SEED_ADMIN_USERNAME).one()
    admin.must_change_password = False
    db_session.commit()

    resp = client.post(
        "/api/auth/login",
        json={
            "username": settings.SEED_ADMIN_USERNAME,
            "password": settings.SEED_ADMIN_PASSWORD,
        },
    )
    assert resp.status_code == 200
    return resp.json()["user"]


def test_admin_routes_block_non_admin_with_403(
    client: TestClient,
    db_session: Session,
) -> None:
    run_seed(db_session, with_demo_users=True)

    # Maria é apenas SOLICITANTE
    login = client.post("/api/auth/login", json={"username": "maria.silva", "password": "123456"})
    assert login.status_code == 200

    assert client.get("/api/admin/users").status_code == 403
    assert (
        client.post(
            "/api/admin/users",
            json={
                "username": "novo.teste",
                "full_name": "Novo Teste",
                "roles": ["SOLICITANTE"],
            },
        ).status_code
        == 403
    )
    assert client.patch("/api/admin/users/1", json={"full_name": "Alterado"}).status_code == 403
    assert client.post("/api/admin/users/1/reset-password").status_code == 403

    assert client.get("/api/admin/categories").status_code == 403
    assert client.post("/api/admin/categories", json={"name": "Nova Cat"}).status_code == 403
    assert client.patch("/api/admin/categories/1", json={"name": "Alt Cat"}).status_code == 403

    assert client.get("/api/admin/departments").status_code == 403
    assert client.post("/api/admin/departments", json={"name": "Novo Depto"}).status_code == 403
    assert client.patch("/api/admin/departments/1", json={"name": "Alt Depto"}).status_code == 403

    assert client.get("/api/admin/settings").status_code == 403
    assert (
        client.put(
            "/api/admin/settings",
            json={
                "organization_name": "Nova Org",
                "require_quote_on_create": "NONE",
                "approval_flow_mode": "SINGLE",
                "enable_departments": False,
                "auto_approve_limit_brl": 0.0,
            },
        ).status_code
        == 403
    )


def test_admin_users_crud_and_last_admin_protections(
    client: TestClient,
    db_session: Session,
) -> None:
    admin_user = _login_as_ready_admin(client, db_session)

    # 1. Listagem ordenada por full_name
    list_resp = client.get("/api/admin/users")
    assert list_resp.status_code == 200
    users = list_resp.json()
    assert len(users) == 4
    full_names = [u["full_name"] for u in users]
    assert full_names == sorted(full_names)

    # Buscar um departamento existente para vincular
    depts_resp = client.get("/api/admin/departments")
    assert depts_resp.status_code == 200
    dept_id = depts_resp.json()[0]["id"]
    dept_name = depts_resp.json()[0]["name"]

    # 2. Criar usuário sem temporary_password -> gera senha legível de 8 chars e normaliza username
    create_resp = client.post(
        "/api/admin/users",
        json={
            "username": "  Joao.Pedro  ",
            "full_name": "João Pedro",
            "email": "JOAO@Vianney.org",
            "department_id": dept_id,
            "roles": ["SOLICITANTE", "COMPRADOR"],
        },
    )
    assert create_resp.status_code == 201
    created_body = create_resp.json()
    assert len(created_body["temporary_password"]) == 8
    joao = created_body["user"]
    assert joao["username"] == "joao.pedro"
    assert joao["email"] == "joao@vianney.org"
    assert joao["department_id"] == dept_id
    assert joao["department_name"] == dept_name
    assert joao["roles"] == ["COMPRADOR", "SOLICITANTE"]
    assert joao["must_change_password"] is True
    assert joao["is_active"] is True

    # 3. Duplicado username -> 409
    dup_user = client.post(
        "/api/admin/users",
        json={
            "username": "joao.pedro",
            "full_name": "Outro João",
            "roles": ["SOLICITANTE"],
        },
    )
    assert dup_user.status_code == 409

    # 4. Duplicado email -> 409
    dup_email = client.post(
        "/api/admin/users",
        json={
            "username": "outro.usuario",
            "full_name": "Outro Usuário",
            "email": "joao@vianney.org",
            "roles": ["SOLICITANTE"],
        },
    )
    assert dup_email.status_code == 409

    # 5. Admin não pode desativar a si mesmo (400)
    self_deactivate = client.patch(
        f"/api/admin/users/{admin_user['id']}",
        json={"is_active": False},
    )
    assert self_deactivate.status_code == 400

    # 6. Admin não pode remover papel ADMIN sendo o último ADMIN ativo (400)
    remove_last_admin = client.patch(
        f"/api/admin/users/{admin_user['id']}",
        json={"roles": ["SOLICITANTE"]},
    )
    assert remove_last_admin.status_code == 400

    # 7. Editar usuário comum: alterar papéis e depois desativar incrementa token_version
    joao_entity = db_session.get(User, joao["id"])
    assert joao_entity is not None
    initial_version = joao_entity.token_version

    patch_roles = client.patch(
        f"/api/admin/users/{joao['id']}",
        json={"roles": ["ADMIN", "SOLICITANTE"], "department_id": None},
    )
    assert patch_roles.status_code == 200
    assert patch_roles.json()["roles"] == ["ADMIN", "SOLICITANTE"]
    assert patch_roles.json()["department_id"] is None
    assert patch_roles.json()["department_name"] is None
    db_session.refresh(joao_entity)
    assert joao_entity.token_version == initial_version + 1

    # Agora existem 2 ADMINs ativos; desativar joao é permitido e incrementa token_version
    deactivate_joao = client.patch(
        f"/api/admin/users/{joao['id']}",
        json={"is_active": False},
    )
    assert deactivate_joao.status_code == 200
    assert deactivate_joao.json()["is_active"] is False
    db_session.refresh(joao_entity)
    assert joao_entity.token_version == initial_version + 2


def test_admin_reset_password_invalidates_old_cookie_and_forces_change(
    client: TestClient,
    db_session: Session,
) -> None:
    _login_as_ready_admin(client, db_session)
    admin_cookie = client.cookies.get(settings.COOKIE_NAME)
    assert admin_cookie is not None

    # 1. Login como maria.silva e guarda cookie antigo dela
    maria_login = client.post(
        "/api/auth/login",
        json={"username": "maria.silva", "password": "123456"},
    )
    assert maria_login.status_code == 200
    maria_old_cookie = maria_login.cookies.get(settings.COOKIE_NAME)
    assert maria_old_cookie is not None
    maria_id = maria_login.json()["user"]["id"]

    # Confirma que Maria acessa /api/categories normalmente antes do reset
    assert client.get("/api/categories").status_code == 200

    # 2. Volta para sessão do admin e faz reset de senha da Maria (gerada automaticamente)
    client.cookies.clear()
    client.cookies.set(settings.COOKIE_NAME, admin_cookie)
    reset_resp = client.post(f"/api/admin/users/{maria_id}/reset-password")
    assert reset_resp.status_code == 200
    reset_body = reset_resp.json()
    assert reset_body["user_id"] == maria_id
    assert reset_body["username"] == "maria.silva"
    temp_password = reset_body["temporary_password"]
    assert len(temp_password) >= 6

    # 3. Cookie antigo da Maria deve ser rejeitado imediatamente (401)
    client.cookies.clear()
    client.cookies.set(settings.COOKIE_NAME, maria_old_cookie)
    assert client.get("/api/auth/me").status_code == 401

    # 4. Login com a nova senha temporária funciona e exige troca de senha
    client.cookies.clear()
    new_login = client.post(
        "/api/auth/login",
        json={"username": "maria.silva", "password": temp_password},
    )
    assert new_login.status_code == 200
    assert new_login.json()["user"]["must_change_password"] is True

    # 5. Rota de negócio bloqueada com 403 PASSWORD_CHANGE_REQUIRED
    blocked = client.get("/api/categories")
    assert blocked.status_code == 403
    assert blocked.json()["detail"]["code"] == "PASSWORD_CHANGE_REQUIRED"


def test_admin_categories_and_departments_crud(
    client: TestClient,
    db_session: Session,
) -> None:
    admin_user = _login_as_ready_admin(client, db_session)

    # --- Categorias ---
    cat_create = client.post(
        "/api/admin/categories",
        json={"name": "Brinquedos Pedagógicos", "description": "Jogos educativos", "sort_order": 5},
    )
    assert cat_create.status_code == 201
    created_cat = cat_create.json()
    assert created_cat["name"] == "Brinquedos Pedagógicos"
    assert created_cat["is_active"] is True

    # Nome duplicado (case-insensitive) -> 409
    cat_dup = client.post(
        "/api/admin/categories",
        json={"name": "brinquedos pedagógicos"},
    )
    assert cat_dup.status_code == 409

    # Aparece em /api/categories enquanto ativa
    public_cats = client.get("/api/categories").json()
    assert any(c["id"] == created_cat["id"] for c in public_cats)

    # Desativa e renomeia categoria
    cat_patch = client.patch(
        f"/api/admin/categories/{created_cat['id']}",
        json={"name": "Jogos e Brinquedos", "sort_order": 99, "is_active": False},
    )
    assert cat_patch.status_code == 200
    assert cat_patch.json()["name"] == "Jogos e Brinquedos"
    assert cat_patch.json()["is_active"] is False

    # Categoria desativada some de /api/categories, mas permanece em /api/admin/categories
    public_cats_after = client.get("/api/categories").json()
    assert not any(c["id"] == created_cat["id"] for c in public_cats_after)

    admin_cats_after = client.get("/api/admin/categories").json()
    assert any(c["id"] == created_cat["id"] and c["is_active"] is False for c in admin_cats_after)

    # --- Departamentos ---
    dept_create = client.post(
        "/api/admin/departments",
        json={"name": "Oficina de Música", "manager_user_id": admin_user["id"]},
    )
    assert dept_create.status_code == 201
    created_dept = dept_create.json()
    assert created_dept["name"] == "Oficina de Música"
    assert created_dept["manager_user_id"] == admin_user["id"]
    assert created_dept["is_active"] is True

    # Duplicado -> 409
    assert (
        client.post("/api/admin/departments", json={"name": "oficina de música"}).status_code == 409
    )

    # Desativa e remove manager
    dept_patch = client.patch(
        f"/api/admin/departments/{created_dept['id']}",
        json={"name": "Música e Artes", "manager_user_id": None, "is_active": False},
    )
    assert dept_patch.status_code == 200
    assert dept_patch.json()["name"] == "Música e Artes"
    assert dept_patch.json()["manager_user_id"] is None
    assert dept_patch.json()["is_active"] is False

    # Departamento desativado some de /api/departments, mas permanece em /api/admin/departments
    public_depts = client.get("/api/departments").json()
    assert not any(d["id"] == created_dept["id"] for d in public_depts)

    admin_depts = client.get("/api/admin/departments").json()
    assert any(d["id"] == created_dept["id"] and d["is_active"] is False for d in admin_depts)


def test_admin_system_settings_update(
    client: TestClient,
    db_session: Session,
) -> None:
    _login_as_ready_admin(client, db_session)

    # GET inicial
    initial = client.get("/api/admin/settings")
    assert initial.status_code == 200
    assert initial.json()["approval_flow_mode"] == "SINGLE"

    # Validação: auto_approve_limit_brl negativo -> 422
    invalid = client.put(
        "/api/admin/settings",
        json={
            "organization_name": "Associação São João Maria Vianney",
            "require_quote_on_create": "VALUE_ONLY",
            "approval_flow_mode": "TWO_STEP_COORD_FIN",
            "enable_departments": True,
            "auto_approve_limit_brl": -10.0,
        },
    )
    assert invalid.status_code == 422

    # Atualização válida
    updated = client.put(
        "/api/admin/settings",
        json={
            "organization_name": "Associação São João Maria Vianney",
            "require_quote_on_create": "VALUE_OR_FILE",
            "approval_flow_mode": "TWO_STEP_COORD_FIN",
            "enable_departments": True,
            "auto_approve_limit_brl": 250.5,
        },
    )
    assert updated.status_code == 200
    body = updated.json()
    assert body["organization_name"] == "Associação São João Maria Vianney"
    assert body["require_quote_on_create"] == "VALUE_OR_FILE"
    assert body["approval_flow_mode"] == "TWO_STEP_COORD_FIN"
    assert body["enable_departments"] is True
    assert body["auto_approve_limit_brl"] == 250.5

    # Confirma persistência em /api/admin/settings e /api/auth/public-info
    check = client.get("/api/admin/settings").json()
    assert check == body
    pub = client.get("/api/auth/public-info").json()
    assert pub["organization_name"] == "Associação São João Maria Vianney"


def test_comprador_manages_categories_but_blocked_from_users_and_settings(
    client: TestClient,
    db_session: Session,
) -> None:
    run_seed(db_session, with_demo_users=True)

    # Ana é COMPRADOR (não ADMIN)
    login = client.post(
        "/api/auth/login",
        json={"username": "ana.compras", "password": "123456"},
    )
    assert login.status_code == 200
    assert "COMPRADOR" in login.json()["user"]["roles"]
    assert "ADMIN" not in login.json()["user"]["roles"]

    # Pode listar, criar e editar categorias em /api/admin/categories
    list_cats = client.get("/api/admin/categories")
    assert list_cats.status_code == 200
    assert len(list_cats.json()) == 7

    created = client.post(
        "/api/admin/categories",
        json={"name": "Hortifruti", "description": "Frutas e verduras frescas", "sort_order": 80},
    )
    assert created.status_code == 201
    cat_id = created.json()["id"]

    patched = client.patch(
        f"/api/admin/categories/{cat_id}",
        json={"description": "Frutas, legumes e verduras", "is_active": False},
    )
    assert patched.status_code == 200
    assert patched.json()["is_active"] is False

    # Recebe 403 em /api/admin/users, /api/admin/departments e /api/admin/settings
    assert client.get("/api/admin/users").status_code == 403
    assert (
        client.post(
            "/api/admin/users",
            json={
                "username": "nao.pode",
                "full_name": "Não Pode",
                "roles": ["SOLICITANTE"],
            },
        ).status_code
        == 403
    )
    assert client.get("/api/admin/departments").status_code == 403
    assert client.get("/api/admin/settings").status_code == 403
    assert (
        client.put(
            "/api/admin/settings",
            json={
                "organization_name": "Tentativa",
                "require_quote_on_create": "NONE",
                "approval_flow_mode": "SINGLE",
                "enable_departments": False,
                "enable_stock": True,
                "auto_approve_limit_brl": 0.0,
            },
        ).status_code
        == 403
    )
