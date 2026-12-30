"""One extra table the Central Bank will not give us must not hold back the rest.

Since 5 December 2026 its site has answered our server with a challenge page,
so the bond register can't be read. It was recorded as an error, and any error
in any step stops the night from refreshing the pages. The debt totals had
arrived, and the bond list already stored still stands under its own date.
"""
import pytest

from seeding import freshness
from seeding.config import SeedingSettings
from seeding.domains import national_debt
from seeding.types import DomainRunContext


@pytest.fixture()
def run(monkeypatch, db_session):
    def _run(payload, mark):
        def fetched(*_):
            mark("national_debt")
            return {"loans": [{}], **payload}

        freshness.reset("national_debt")
        monkeypatch.setattr(national_debt.fetcher, "fetch_debt_payload", fetched)
        monkeypatch.setattr(national_debt.parser, "parse_debt_payload", lambda _: [object()])
        monkeypatch.setattr(national_debt.writer, "write_verified_debt_records", lambda *a, **k: (0, 1))
        result = national_debt.run(db_session, SeedingSettings(live_pdf_fetch_enabled=True), DomainRunContext(None, False))
        return result, freshness.get("national_debt")

    return _run


def test_a_missing_bond_table_is_a_reported_gap_not_an_error(run):
    result, source = run({}, freshness.mark_live)
    assert result.errors == []
    assert (source["mode"], source["reason"]) == ("partial", "bond_register_unavailable")


def test_a_bond_table_that_cannot_be_written_is_still_an_error(run, monkeypatch):
    def broken(*_):
        raise ValueError("bad row")

    monkeypatch.setattr(national_debt.instrument_writer, "write_bond_register", broken)
    result, source = run({"bond_register": {"securities": []}}, freshness.mark_live)
    assert result.errors == ["Bond register write failed: bad row"]
    assert source["mode"] == "live"


def test_it_never_makes_a_run_that_reached_nobody_look_partly_fresh(run):
    result, source = run({}, lambda domain: freshness.mark_fixture(domain, reason="no_live_overlay_applied"))
    assert len(result.errors) == 1
    assert (source["mode"], source["reason"]) == ("fixture", "no_live_overlay_applied")
