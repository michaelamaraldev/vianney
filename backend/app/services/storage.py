from dataclasses import dataclass
from pathlib import Path
from typing import Protocol
import uuid

from fastapi import HTTPException, UploadFile, status

from app.core.config import settings

ALLOWED_EXTENSIONS = {".pdf", ".jpg", ".jpeg", ".png", ".webp"}
MAGIC_SIGNATURES: dict[str, tuple[bytes, ...]] = {
    ".pdf": (b"%PDF-",),
    ".jpg": (b"\xff\xd8\xff",),
    ".jpeg": (b"\xff\xd8\xff",),
    ".png": (b"\x89PNG\r\n\x1a\n",),
    ".webp": (b"RIFF",),
}
EXTENSION_TO_MIME: dict[str, str] = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}


@dataclass(frozen=True)
class StoredFileInfo:
    storage_key: str
    original_name: str
    mime_type: str
    size_bytes: int


class StorageBackend(Protocol):
    async def save_upload(self, file: UploadFile, subfolder: str = "quotes") -> StoredFileInfo: ...
    def resolve_local_path(self, storage_key: str) -> Path: ...


def _validate_file_bytes(filename: str, content: bytes) -> tuple[str, str]:
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Formato de arquivo não permitido. Envie PDF ou imagem (JPG, PNG, WEBP).",
        )

    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    if len(content) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="O arquivo enviado está vazio.",
        )
    if len(content) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Arquivo muito grande. O limite máximo é de {settings.MAX_UPLOAD_SIZE_MB} MB.",
        )

    signatures = MAGIC_SIGNATURES[ext]
    if not any(content.startswith(sig) for sig in signatures):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="O conteúdo do arquivo não corresponde ao formato informado.",
        )
    if ext == ".webp" and content[8:12] != b"WEBP":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Arquivo WEBP inválido.",
        )

    return ext, EXTENSION_TO_MIME[ext]


class LocalStorageBackend:
    def __init__(self, base_dir: str) -> None:
        self.base_dir = Path(base_dir).resolve()
        self.base_dir.mkdir(parents=True, exist_ok=True)

    async def save_upload(self, file: UploadFile, subfolder: str = "quotes") -> StoredFileInfo:
        original_name = Path(file.filename or "anexo").name
        content = await file.read()
        ext, mime_type = _validate_file_bytes(original_name, content)

        safe_key = f"{subfolder}/{uuid.uuid4().hex}{ext}"
        target_path = (self.base_dir / safe_key).resolve()
        if not str(target_path).startswith(str(self.base_dir)):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Caminho de arquivo inválido.")

        target_path.parent.mkdir(parents=True, exist_ok=True)
        target_path.write_bytes(content)

        return StoredFileInfo(
            storage_key=safe_key,
            original_name=original_name,
            mime_type=mime_type,
            size_bytes=len(content),
        )

    def resolve_local_path(self, storage_key: str) -> Path:
        candidate = (self.base_dir / storage_key).resolve()
        if not str(candidate).startswith(str(self.base_dir)) or not candidate.is_file():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Anexo não encontrado.")
        return candidate


class SupabaseStorageBackend:
    """Adaptador preparado para Supabase Storage (1 GB gratuito sem cartão) — Dias 3-4."""

    async def save_upload(self, file: UploadFile, subfolder: str = "quotes") -> StoredFileInfo:
        raise NotImplementedError("SupabaseStorageBackend será conectado no bloco de upload em nuvem.")

    def resolve_local_path(self, storage_key: str) -> Path:
        raise NotImplementedError("Arquivos no Supabase utilizam Signed URL.")


def get_storage_backend() -> StorageBackend:
    if settings.STORAGE_BACKEND.lower() == "supabase":
        return SupabaseStorageBackend()
    return LocalStorageBackend(settings.LOCAL_UPLOAD_DIR)
