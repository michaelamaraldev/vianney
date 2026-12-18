import asyncio
from io import BytesIO

from fastapi import HTTPException, UploadFile
from fastapi.testclient import TestClient
import httpx
import pytest
from sqlalchemy.orm import Session

from app.core.config import DEFAULT_SECRET_KEY, Settings, settings
from app.models.entities import Category
from app.seed import run_seed
from app.services.storage import SupabaseStorageBackend, get_storage_backend

VALID_PDF = b"%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"
FAKE_EXE_AS_PDF = b"MZ\x90\x00\x03\x00\x00\x00executavel_malicioso"


def _make_upload(filename: str, content: bytes) -> UploadFile:
    return UploadFile(filename=filename, file=BytesIO(content))


def test_supabase_upload_valid_pdf_with_mock_transport() -> None:
    captured: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(200, json={"Key": "quotes/mock.pdf"})

    backend = SupabaseStorageBackend(
        supabase_url="https://demo.supabase.co/",
        service_role_key="service-role-secret",
        bucket="quotes",
        transport=httpx.MockTransport(handler),
    )

    stored = asyncio.run(backend.save_upload(_make_upload("orcamento_papelaria.pdf", VALID_PDF)))

    assert stored.original_name == "orcamento_papelaria.pdf"
    assert stored.mime_type == "application/pdf"
    assert stored.size_bytes == len(VALID_PDF)
    assert stored.storage_key.startswith("quotes/")
    assert stored.storage_key.endswith(".pdf")

    assert len(captured) == 1
    req = captured[0]
    assert req.method == "POST"
    assert str(req.url) == f"https://demo.supabase.co/storage/v1/object/quotes/{stored.storage_key}"
    assert req.headers["authorization"] == "Bearer service-role-secret"
    assert req.headers["apikey"] == "service-role-secret"
    assert req.headers["content-type"] == "application/pdf"
    assert req.headers["x-upsert"] == "false"
    assert req.content == VALID_PDF


def test_supabase_upload_blocks_disguised_exe_without_calling_api() -> None:
    called = False

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal called
        called = True
        return httpx.Response(200)

    backend = SupabaseStorageBackend(
        supabase_url="https://demo.supabase.co",
        service_role_key="service-role-secret",
        bucket="quotes",
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(backend.save_upload(_make_upload("falso.pdf", FAKE_EXE_AS_PDF)))

    assert exc_info.value.status_code == 400
    assert called is False


def test_supabase_upload_http_error_returns_502() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, json={"error": "Internal Server Error"})

    backend = SupabaseStorageBackend(
        supabase_url="https://demo.supabase.co",
        service_role_key="service-role-secret",
        bucket="quotes",
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(backend.save_upload(_make_upload("orcamento.pdf", VALID_PDF)))

    assert exc_info.value.status_code == 502


def test_supabase_read_file_returns_bytes() -> None:
    captured: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(200, content=VALID_PDF, headers={"Content-Type": "application/pdf"})

    backend = SupabaseStorageBackend(
        supabase_url="https://demo.supabase.co",
        service_role_key="service-role-secret",
        bucket="quotes",
        transport=httpx.MockTransport(handler),
    )

    content = asyncio.run(backend.read_file("quotes/abc123.pdf"))

    assert content == VALID_PDF
    assert len(captured) == 1
    req = captured[0]
    assert req.method == "GET"
    assert str(req.url) == "https://demo.supabase.co/storage/v1/object/authenticated/quotes/quotes/abc123.pdf"
    assert req.headers["authorization"] == "Bearer service-role-secret"
    assert req.headers["apikey"] == "service-role-secret"


@pytest.mark.parametrize("status_code", [404, 400])
def test_supabase_read_file_missing_object_returns_404(status_code: int) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status_code, json={"error": "not_found"})

    backend = SupabaseStorageBackend(
        supabase_url="https://demo.supabase.co",
        service_role_key="service-role-secret",
        bucket="quotes",
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(backend.read_file("quotes/inexistente.pdf"))

    assert exc_info.value.status_code == 404


def test_supabase_read_file_upstream_error_returns_502() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, text="Service Unavailable")

    backend = SupabaseStorageBackend(
        supabase_url="https://demo.supabase.co",
        service_role_key="service-role-secret",
        bucket="quotes",
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(backend.read_file("quotes/falha.pdf"))

    assert exc_info.value.status_code == 502


def test_get_storage_backend_validates_missing_supabase_vars(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "STORAGE_BACKEND", "supabase")
    monkeypatch.setattr(settings, "SUPABASE_URL", "")
    monkeypatch.setattr(settings, "SUPABASE_SERVICE_ROLE_KEY", "")

    with pytest.raises(ValueError, match="SUPABASE_URL"):
        get_storage_backend()

    monkeypatch.setattr(settings, "SUPABASE_URL", "https://demo.supabase.co")
    monkeypatch.setattr(settings, "SUPABASE_SERVICE_ROLE_KEY", "")

    with pytest.raises(ValueError, match="SUPABASE_SERVICE_ROLE_KEY"):
        get_storage_backend()

    monkeypatch.setattr(settings, "SUPABASE_SERVICE_ROLE_KEY", "service-role-secret")
    backend = get_storage_backend()
    assert isinstance(backend, SupabaseStorageBackend)


def test_config_is_default_secret_key_and_supabase_validation() -> None:
    default_cfg = Settings(_env_file=None, SECRET_KEY=DEFAULT_SECRET_KEY)
    assert default_cfg.is_default_secret_key() is True

    custom_cfg = Settings(_env_file=None, SECRET_KEY="minha-chave-segura-em-producao")
    assert custom_cfg.is_default_secret_key() is False

    with pytest.raises(ValueError, match="SUPABASE_URL"):
        Settings(
            _env_file=None,
            STORAGE_BACKEND="supabase",
            SUPABASE_URL="",
            SUPABASE_SERVICE_ROLE_KEY="",
        )


def test_quote_route_end_to_end_with_supabase_backend(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    store: dict[str, bytes] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST":
            key = request.url.path.split("/storage/v1/object/quotes/", 1)[1]
            store[key] = request.content
            return httpx.Response(200, json={"Key": f"quotes/{key}"})
        if request.method == "GET":
            key = request.url.path.split("/storage/v1/object/authenticated/quotes/", 1)[1]
            if key not in store:
                return httpx.Response(404, json={"error": "not_found"})
            return httpx.Response(200, content=store[key])
        return httpx.Response(405)

    mock_backend = SupabaseStorageBackend(
        supabase_url="https://demo.supabase.co",
        service_role_key="service-role-secret",
        bucket="quotes",
        transport=httpx.MockTransport(handler),
    )
    monkeypatch.setattr("app.api.routes.requests.get_storage_backend", lambda: mock_backend)

    run_seed(db_session, with_demo_users=True)
    cat = db_session.query(Category).filter(Category.is_active.is_(True)).order_by(Category.id.asc()).first()
    assert cat is not None

    login_resp = client.post("/api/auth/login", json={"username": "maria.silva", "password": "123456"})
    assert login_resp.status_code == 200

    req_resp = client.post(
        "/api/requests",
        json={
            "category_id": cat.id,
            "item_name": "Papel Toalha",
            "quantity": "4",
            "unit": "pct",
            "estimated_total_brl": "60.00",
        },
    )
    assert req_resp.status_code == 201
    req_id = req_resp.json()["id"]

    upload_resp = client.post(
        f"/api/requests/{req_id}/quotes",
        data={"quote_type": "ESTIMATIVA_SOLICITANTE", "amount_brl": "58.00"},
        files={"file": ("orçamento_fornecedor.pdf", VALID_PDF, "application/pdf")},
    )
    assert upload_resp.status_code == 201, upload_resp.text
    quote_id = upload_resp.json()["id"]

    download_resp = client.get(f"/api/requests/{req_id}/quotes/{quote_id}/file")
    assert download_resp.status_code == 200
    assert download_resp.content == VALID_PDF
    assert "application/pdf" in download_resp.headers.get("content-type", "")
    assert "attachment;" in download_resp.headers.get("content-disposition", "")
    assert "service-role-secret" not in str(download_resp.headers)


def test_supabase_delete_file_outcomes() -> None:
    captured: list[httpx.Request] = []

    def handler_ok(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(200, json={"message": "Successfully deleted"})

    backend_ok = SupabaseStorageBackend(
        supabase_url="https://demo.supabase.co/",
        service_role_key="service-role-secret",
        bucket="quotes",
        transport=httpx.MockTransport(handler_ok),
    )
    assert asyncio.run(backend_ok.delete_file("quotes/abc.pdf")) is True
    assert len(captured) == 1
    assert captured[0].method == "DELETE"
    assert str(captured[0].url) == "https://demo.supabase.co/storage/v1/object/quotes/quotes/abc.pdf"

    backend_missing = SupabaseStorageBackend(
        supabase_url="https://demo.supabase.co",
        service_role_key="service-role-secret",
        bucket="quotes",
        transport=httpx.MockTransport(lambda _req: httpx.Response(404)),
    )
    assert asyncio.run(backend_missing.delete_file("quotes/missing.pdf")) is False

    def handler_network_err(_req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection failed")

    backend_err = SupabaseStorageBackend(
        supabase_url="https://demo.supabase.co",
        service_role_key="service-role-secret",
        bucket="quotes",
        transport=httpx.MockTransport(handler_network_err),
    )
    assert asyncio.run(backend_err.delete_file("quotes/err.pdf")) is False

