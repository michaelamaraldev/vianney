from pathlib import Path
from typing import Literal

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BACKEND_ROOT.parent
DEFAULT_SECRET_KEY = "dev-only-secret-key-troque-em-producao-vianney-2026"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(BACKEND_ROOT / ".env"), str(PROJECT_ROOT / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "Sistema de Pedidos de Compra"
    DATABASE_URL: str = f"sqlite:///{(BACKEND_ROOT / 'data' / 'app.db').as_posix()}"

    SECRET_KEY: str = DEFAULT_SECRET_KEY
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_HOURS: int = 12
    COOKIE_NAME: str = "vianney_session"
    COOKIE_SECURE: bool = False
    ENABLE_API_DOCS: bool = True
    LOGIN_RATE_LIMIT_MAX_ATTEMPTS: int = 10
    LOGIN_RATE_LIMIT_WINDOW_SECONDS: int = 60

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
    SEED_ORG_NAME: str = "Associação de Assistência Social São João Vianney"

    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_USE_TLS: bool = True
    EMAIL_FROM: str = ""
    BREVO_API_KEY: str = ""
    RESEND_API_KEY: str = ""
    APP_PUBLIC_URL: str = ""

    def get_email_provider(self) -> Literal["brevo", "resend", "smtp", "none"]:
        if self.RESEND_API_KEY.strip():
            return "resend"
        if self.BREVO_API_KEY.strip():
            return "brevo"
        if self.SMTP_HOST.strip():
            return "smtp"
        return "none"

    def is_default_secret_key(self) -> bool:
        return self.SECRET_KEY == DEFAULT_SECRET_KEY

    def validate_storage_config(self) -> None:
        backend = self.STORAGE_BACKEND.strip().lower()
        if backend not in {"local", "supabase"}:
            raise ValueError(
                f"STORAGE_BACKEND inválido: {self.STORAGE_BACKEND!r}. Valores aceitos: 'local' ou 'supabase'."
            )
        if backend == "supabase":
            missing: list[str] = []
            if not self.SUPABASE_URL.strip():
                missing.append("SUPABASE_URL")
            if not self.SUPABASE_SERVICE_ROLE_KEY.strip():
                missing.append("SUPABASE_SERVICE_ROLE_KEY")
            if not self.SUPABASE_STORAGE_BUCKET.strip():
                missing.append("SUPABASE_STORAGE_BUCKET")
            if missing:
                raise ValueError(
                    "STORAGE_BACKEND=supabase exige as variáveis configuradas: "
                    + ", ".join(missing)
                    + "."
                )

    @model_validator(mode="after")
    def _validate_settings(self) -> "Settings":
        self.validate_storage_config()
        return self


settings = Settings()
