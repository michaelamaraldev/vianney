from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint

from app.api.routes import admin, auth, catalog, health, requests, stock
from app.core.config import settings
from app.core.rate_limit import login_rate_limiter

SPA_CSP_POLICY = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob:; "
    "font-src 'self' data:; "
    "connect-src 'self'; "
    "form-action 'self' https://wa.me; "
    "base-uri 'self'; "
    "object-src 'none'; "
    "frame-ancestors 'none'"
)

DOCS_CSP_POLICY = (
    "default-src 'self'; "
    "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
    "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
    "img-src 'self' data: blob: https://fastapi.tiangolo.com; "
    "font-src 'self' data: https://cdn.jsdelivr.net; "
    "connect-src 'self'; "
    "base-uri 'self'; "
    "object-src 'none'; "
    "frame-ancestors 'none'"
)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(
        self,
        request: Request,
        call_next: RequestResponseEndpoint,
    ) -> Response:
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault(
            "Permissions-Policy",
            "camera=(), microphone=(), geolocation=()",
        )
        is_docs_path = request.url.path.startswith("/api/docs") or request.url.path.startswith(
            "/api/redoc"
        )
        response.headers.setdefault(
            "Content-Security-Policy",
            DOCS_CSP_POLICY if is_docs_path else SPA_CSP_POLICY,
        )
        if settings.COOKIE_SECURE:
            response.headers.setdefault(
                "Strict-Transport-Security",
                "max-age=31536000; includeSubDomains",
            )
        return response


def create_app(static_dir_override: str | None = None) -> FastAPI:
    login_rate_limiter.reset()

    application = FastAPI(
        title=settings.APP_NAME,
        version="0.1.0",
        docs_url="/api/docs" if settings.ENABLE_API_DOCS else None,
        redoc_url="/api/redoc" if settings.ENABLE_API_DOCS else None,
        openapi_url="/api/openapi.json" if settings.ENABLE_API_DOCS else None,
    )

    application.add_middleware(SecurityHeadersMiddleware)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.include_router(health.router, prefix="/api")
    application.include_router(auth.router, prefix="/api")
    application.include_router(catalog.router, prefix="/api")
    application.include_router(requests.router, prefix="/api")
    application.include_router(admin.router, prefix="/api")
    application.include_router(stock.router, prefix="/api")

    frontend_dist = Path(static_dir_override or settings.STATIC_FRONTEND_DIR)
    index_html = frontend_dist / "index.html"
    if frontend_dist.is_dir() and index_html.is_file():
        assets_dir = frontend_dist / "assets"
        if assets_dir.is_dir():
            application.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        @application.get("/{full_path:path}", include_in_schema=False)
        def serve_spa(full_path: str) -> FileResponse:
            if full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="Rota de API não encontrada.")
            candidate = (frontend_dist / full_path).resolve()
            if (
                full_path
                and str(candidate).startswith(str(frontend_dist.resolve()))
                and candidate.is_file()
            ):
                return FileResponse(str(candidate))
            return FileResponse(str(index_html))

    return application


app = create_app()
