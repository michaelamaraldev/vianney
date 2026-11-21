from collections.abc import Generator
from pathlib import Path

from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import Session, sessionmaker

from app.api.deps import get_db
from app.db.session import build_engine
from app.main import create_app
from app.models import Base


@pytest.fixture()
def db_session(tmp_path: Path) -> Generator[Session, None, None]:
    test_db_path = tmp_path / "test_vianney.db"
    test_engine = build_engine(f"sqlite:///{test_db_path.as_posix()}")
    Base.metadata.create_all(bind=test_engine)
    TestingSessionLocal = sessionmaker(bind=test_engine, autoflush=False, autocommit=False)

    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        test_engine.dispose()


@pytest.fixture()
def client(db_session: Session, tmp_path: Path) -> Generator[TestClient, None, None]:
    test_app = create_app(static_dir_override=str(tmp_path / "no_dist"))

    def _override_get_db() -> Generator[Session, None, None]:
        yield db_session

    test_app.dependency_overrides[get_db] = _override_get_db
    with TestClient(test_app) as test_client:
        yield test_client
