from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.api.routes import admin, auth, catalog, health, requests
from app.core.config import settings


def create_app(static_dir_override: str | None = None) -> FastAPI:
    application = FastAPI(
        title=settings.APP_NAME,
        version="0.1.0",
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
    )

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
