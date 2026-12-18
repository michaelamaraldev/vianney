from dataclasses import dataclass
import logging
from pathlib import Path
from typing import Protocol
import uuid

from fastapi import HTTPException, UploadFile, status
import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)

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
    async def read_file(self, storage_key: str) -> bytes: ...
    async def delete_file(self, storage_key: str) -> bool: ...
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

    async def read_file(self, storage_key: str) -> bytes:
        return self.resolve_local_path(storage_key).read_bytes()

    async def delete_file(self, storage_key: str) -> bool:
        normalized_key = storage_key.strip().lstrip("/")
        if not normalized_key or ".." in Path(normalized_key).parts:
            return False
        candidate = (self.base_dir / normalized_key).resolve()
        if not str(candidate).startswith(str(self.base_dir)) or not candidate.is_file():
            return False
        try:
            candidate.unlink(missing_ok=True)
            return True
        except OSError as exc:
            logger.warning("Falha ao remover anexo local '%s': %s", normalized_key, exc)
            return False


class SupabaseStorageBackend:
    """Adaptador para Supabase Storage via REST API autenticada com service_role."""

    def __init__(
        self,
        supabase_url: str | None = None,
        service_role_key: str | None = None,
        bucket: str | None = None,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
        timeout: float = 30.0,
    ) -> None:
        self.supabase_url = (
            supabase_url if supabase_url is not None else settings.SUPABASE_URL
        ).strip().rstrip("/")
        self.service_role_key = (
            service_role_key if service_role_key is not None else settings.SUPABASE_SERVICE_ROLE_KEY
        ).strip()
        self.bucket = (
            bucket if bucket is not None else settings.SUPABASE_STORAGE_BUCKET
        ).strip().strip("/")
        self._transport = transport
        self._timeout = timeout

        missing: list[str] = []
        if not self.supabase_url:
            missing.append("SUPABASE_URL")
        if not self.service_role_key:
            missing.append("SUPABASE_SERVICE_ROLE_KEY")
        if not self.bucket:
            missing.append("SUPABASE_STORAGE_BUCKET")
        if missing:
            raise ValueError(
                "Configuração do Supabase Storage incompleta. Defina: " + ", ".join(missing) + "."
            )

    def _auth_headers(self, extra: dict[str, str] | None = None) -> dict[str, str]:
        headers = {
            "Authorization": f"Bearer {self.service_role_key}",
            "apikey": self.service_role_key,
        }
        if extra:
            headers.update(extra)
        return headers

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(timeout=self._timeout, transport=self._transport)

    async def save_upload(self, file: UploadFile, subfolder: str = "quotes") -> StoredFileInfo:
        original_name = Path(file.filename or "anexo").name
        content = await file.read()
        ext, mime_type = _validate_file_bytes(original_name, content)

        clean_subfolder = subfolder.strip("/")
        if clean_subfolder and ".." in Path(clean_subfolder).parts:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Caminho de arquivo inválido.")
        safe_key = f"{clean_subfolder}/{uuid.uuid4().hex}{ext}" if clean_subfolder else f"{uuid.uuid4().hex}{ext}"

        upload_url = f"{self.supabase_url}/storage/v1/object/{self.bucket}/{safe_key}"
        headers = self._auth_headers(
            {
                "Content-Type": mime_type,
                "x-upsert": "false",
            }
        )

        try:
            async with self._client() as client:
                response = await client.post(upload_url, headers=headers, content=content)
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Falha ao enviar anexo para o armazenamento.",
            ) from exc

        if response.status_code >= 400:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Falha ao enviar anexo para o armazenamento.",
            )

        return StoredFileInfo(
            storage_key=safe_key,
            original_name=original_name,
            mime_type=mime_type,
            size_bytes=len(content),
        )

    async def read_file(self, storage_key: str) -> bytes:
        normalized_key = storage_key.strip().lstrip("/")
        if not normalized_key or ".." in Path(normalized_key).parts:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Anexo não encontrado.")

        download_url = f"{self.supabase_url}/storage/v1/object/authenticated/{self.bucket}/{normalized_key}"
        headers = self._auth_headers()

        try:
            async with self._client() as client:
                response = await client.get(download_url, headers=headers)
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Falha ao acessar armazenamento de anexos.",
            ) from exc

        if response.status_code in (status.HTTP_400_BAD_REQUEST, status.HTTP_404_NOT_FOUND):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Anexo não encontrado.")
        if response.status_code >= 400:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Falha ao acessar armazenamento de anexos.",
            )

        return response.content

    async def delete_file(self, storage_key: str) -> bool:
        normalized_key = storage_key.strip().lstrip("/")
        if not normalized_key or ".." in Path(normalized_key).parts:
            return False

        delete_url = f"{self.supabase_url}/storage/v1/object/{self.bucket}/{normalized_key}"
        headers = self._auth_headers()
        try:
            async with self._client() as client:
                response = await client.delete(delete_url, headers=headers)
        except httpx.HTTPError as exc:
            logger.warning("Falha de rede ao remover anexo '%s' no Supabase: %s", normalized_key, exc)
            return False

        if response.status_code in (status.HTTP_400_BAD_REQUEST, status.HTTP_404_NOT_FOUND):
            return False
        if response.status_code >= 400:
            logger.warning(
                "Supabase Storage retornou HTTP %s ao remover '%s'.",
                response.status_code,
                normalized_key,
            )
            return False
        return True

    def resolve_local_path(self, storage_key: str) -> Path:
        raise NotImplementedError("Arquivos no Supabase devem ser lidos via read_file().")


def get_storage_backend() -> StorageBackend:
    settings.validate_storage_config()
    if settings.STORAGE_BACKEND.strip().lower() == "supabase":
        return SupabaseStorageBackend()
    return LocalStorageBackend(settings.LOCAL_UPLOAD_DIR)
