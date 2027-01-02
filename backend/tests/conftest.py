"""Test-level conftest ensuring backend/ is on sys.path before any imports.

NOTE: Do NOT add the repo root to sys.path here — the root contains a stub
`seeding/` package that shadows `backend/seeding/` and breaks imports.
"""
import hashlib
import os
import sys

import pytest

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)


def pytest_make_parametrize_id(config, val, argname):
    """Keep oversized parser inputs out of case names and hosted log streams."""
    if isinstance(val, (str, bytes)) and len(val) > 128:
        content = val.encode("utf-8", errors="surrogatepass") if isinstance(val, str) else val
        digest = hashlib.sha256(content).hexdigest()[:16]
        return f"{argname}-{type(val).__name__}-{len(val)}-{digest}"
    return None


@pytest.fixture
def pipeline_health_database(tmp_path, monkeypatch):
    """Give the health worker its own factory, never a request-owned session."""
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import database
    import main
    from models import Base

    monkeypatch.setattr(main, "_source_reachability", main.SourceReachability())
    db_path = tmp_path / "pipeline-health.sqlite"
    engine = create_engine(f"sqlite:///{db_path}")
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine)
    monkeypatch.setattr(database, "SessionLocal", factory)
    monkeypatch.setattr(database, "RequestSessionLocal", factory)
    try:
        yield engine
    finally:
        engine.dispose()
        db_path.unlink(missing_ok=True)


@pytest.fixture
def score_from_our_table(monkeypatch):
    """A money score out of the rows a test wrote, as for an older year somebody asks for.

    The newest year's comes out of the report readers see: ``test_money_scores_follow_the_report.py``.
    """
    from services import budget_records

    monkeypatch.setattr(budget_records, "county_score",
                        lambda _name, _asked, **stored: {"figures": stored, "sources": {}, "basis": None})
