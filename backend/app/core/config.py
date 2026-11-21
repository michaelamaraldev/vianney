from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BACKEND_ROOT.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(BACKEND_ROOT / ".env"), str(PROJECT_ROOT / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "Sistema de Pedidos de Compra"
    DATABASE_URL: str = f"sqlite:///{(BACKEND_ROOT / 'data' / 'app.db').as_posix()}"

    SECRET_KEY: str = "dev-only-secret-key-troque-em-producao-vianney-2026"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_HOURS: int = 12
    COOKIE_NAME: str = "vianney_session"
    COOKIE_SECURE: bool = False

    STORAGE_BACKEND: str = "local"
    LOCAL_UPLOAD_DIR: str = str(BACKEND_ROOT / "data" / "uploads")
    MAX_UPLOAD_SIZE_MB: int = 5

    SUPABASE_URL: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = ""
    SUPABASE_STORAGE_BUCKET: str = "quotes"

    CORS_ORIGINS: list[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    STATIC_FRONTEND_DIR: str = str(PROJECT_ROOT / "frontend" / "dist")

    SEED_ADMIN_USERNAME: str = "admin"
    SEED_ADMIN_PASSWORD: str = "admin123"
    SEED_ORG_NAME: str = "Associação de Assistência Social"


settings = Settings()
