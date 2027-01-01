"""No withheld figure may appear on ANY public endpoint.

Why this test exists
--------------------
Stage 0 gated ``audits`` in ``routers/audit_dashboard.py`` — 13 call sites,
correctly, with passing tests — and Gate 0 passed. It did not gate ``main.py``,
which serves 11 more routes that read ``audits``. ``/api/v1/audits/federal``
went on returning all 25 withheld findings and a ``total_amount_in_findings``
of KES 3,313,000,000,000 — exactly the quarantined sum — and the homepage
prefetches it (``frontend/app/page.tsx:73``).

The defect was not the missed endpoint. It was that the gate was verified at
the endpoint that had been edited rather than at the surface a citizen sees.
So this test does not name endpoints: it enumerates them from the live OpenAPI
schema, so an endpoint added tomorrow is covered by construction.

Structure
---------
* a *dark* sentinel — an audit whose source document has no URL. Must appear
  nowhere, in any numeric rendering.
* a *lit* sentinel — an audit whose source document has a URL. Must appear
  somewhere. Without this the suite would pass vacuously if the enumeration
  found nothing or every route 500'd (``prove-baseline-alive``).
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from decimal import Decimal

import pytest
from models import (
    Audit,
    DocumentStatus,
    DocumentType,
    Entity,
    EntityType,
    FiscalPeriod,
    Severity,
    SourceDocument,
)

# Distinctive, implausible, and unlikely to collide with real data or with
# an id, count, timestamp or percentage appearing incidentally in a payload.
DARK_AMOUNT = Decimal("987654321.01")  # withheld — must never surface
LIT_AMOUNT = Decimal("123456789.07")  # publishable — must surface somewhere

COUNTY_ID = 900
NATIONAL_ID = 901
COUNTRY_ID = 1

# Left out on purpose: a sign-in stands in front of them, so no citizen sees
# them. Each one is asked without a sign-in and must refuse, so a public route
# cannot hide here. They are listed but never counted as public routes missed.
SKIP_PREFIXES = (
    "/api/v1/admin",
    "/api/v1/auth",
)
AUTH_GATED = "auth-gated"


def _untried(skipped):
    """The public routes the sweep could not try, each with its reason."""
    return [(path, why) for path, why in skipped if why != AUTH_GATED]


def _assert_more_tried_than_missed(bodies, skipped):
    untried = _untried(skipped)
    gated = [path for path, why in skipped if why == AUTH_GATED]
    assert len(untried) < len(bodies), (
        f"more public routes skipped ({len(untried)}) than exercised "
        f"({len(bodies)}): {untried}; auth-gated, not counted: {gated}"
    )


def _representations(amount: Decimal) -> set[str]:
    """Every way a figure might reach a reader.

    A number withheld from ``total`` but leaked through a formatted label is
    still leaked, so match the abbreviations the frontend's ``fmtKES`` emits
    as well as the raw JSON forms.
    """
    f = float(amount)
    out = {
        str(amount),  # 987654321.01
        str(f),  # 987654321.01
        f"{f:.2f}",
        f"{int(f)}",  # 987654321
        f"{int(f):,}",  # 987,654,321
        f"{f:,.2f}",  # 987,654,321.01
    }
    # fmtKES-style abbreviations, at the precisions used across the app
    for div, suffix in ((1e9, "B"), (1e6, "M"), (1e3, "K")):
        if f >= div:
            for places in (0, 1, 2, 3):
                out.add(f"{f / div:.{places}f}{suffix}")
                out.add(f"KES {f / div:.{places}f}{suffix}")
    return {s for s in out if len(s) >= 6}  # drop anything too short to be distinctive


def _body_contains(body: str, amount: Decimal) -> str | None:
    """Return the matching representation, or None."""
    # Compare against a comma-stripped copy too, so "987,654,321" is caught
    # even when we only generated the bare digits.
    stripped = body.replace(",", "")
    # A whole number only: 45,000,000 is not served by a page that says
    # 754,945,000,000, but its last digits are the same.
    def whole(rep: str, text: str) -> bool:
        return re.search(rf"(?<!\d){re.escape(rep)}(?!\d)", text) is not None

    for rep in _representations(amount):
        if whole(rep, body) or whole(rep.replace(",", ""), stripped):
            return rep
    return None


def test_a_leak_is_a_whole_number_not_the_tail_of_a_longer_one():
    amount = Decimal("45000000")
    for leaked in ('{"a":45000000}', '{"a":45000000.0}', '"KES 45,000,000"', '[1,45000000,2]', '"45.00M"'):
        assert _body_contains(leaked, amount), leaked
    for other in ('{"a":754945000000}', '"KES 1,145,000,000"', '{"a":450000001}'):
        assert _body_contains(other, amount) is None, other


@pytest.fixture()
def sentinels(db_session, seed_country):
    """One withheld audit and one publishable audit, otherwise identical."""
    dark_doc = SourceDocument(
        id=1836,
        country_id=seed_country.id,
        publisher="Office of the Auditor General",
        title="Report of the Auditor General on the National Government FY2023/2024",
        url=None,  # <- the defect: nothing a reader can open
        fetch_date=datetime(2024, 12, 15, tzinfo=timezone.utc),
        doc_type=DocumentType.AUDIT,
        status=DocumentStatus.AVAILABLE,  # ...yet marked available
    )
    lit_doc = SourceDocument(
        id=2392,
        country_id=seed_country.id,
        publisher="Office of the Auditor-General",
        title="Auditor-General's Report on National Government 2024-2025",
        url="https://www.oagkenya.go.ke/wp-content/uploads/2026/05/national.pdf",
        fetch_date=datetime(2026, 7, 19, tzinfo=timezone.utc),
        doc_type=DocumentType.AUDIT,
        status=DocumentStatus.AVAILABLE,
    )
    county = Entity(
        id=COUNTY_ID,
        country_id=seed_country.id,
        type=EntityType.COUNTY,
        canonical_name="Nairobi County",
        slug="nairobi-sentinel",
        meta={"county_code": "001"},
    )
    national = Entity(
        id=NATIONAL_ID,
        country_id=seed_country.id,
        type=EntityType.NATIONAL,
        canonical_name="National Government of Kenya",
        slug="national-sentinel",
    )
    period = FiscalPeriod(
        id=900,
        country_id=seed_country.id,
        label="FY2024/25",
        start_date=datetime(2024, 7, 1),
        end_date=datetime(2025, 6, 30),
    )
    db_session.add_all([dark_doc, lit_doc, county, national, period])
    db_session.flush()

    def mk(entity_id, doc_id, amount, tag):
        return Audit(
            entity_id=entity_id,
            period_id=period.id,
            finding_text=f"{tag} sentinel finding KES {amount}",
            severity=Severity.CRITICAL,
            source_document_id=doc_id,
            query_type="financial_audit",
            amount=amount,
            status="Unresolved",
            audit_opinion="Adverse",
            audit_year=2025,
            # /audits/federal sums provenance[0].amount_involved, not .amount,
            # so the sentinel has to be reachable by both paths.
            provenance=[{"amount_involved": f"{amount}", "status": "pending"}],
            # Tier B (#137): a published finding cites a page.
            page_ref="p.409",
        )

    db_session.add_all(
        [
            mk(NATIONAL_ID, dark_doc.id, DARK_AMOUNT, "dark"),
            mk(COUNTY_ID, dark_doc.id, DARK_AMOUNT, "dark"),
            mk(NATIONAL_ID, lit_doc.id, LIT_AMOUNT, "lit"),
            mk(COUNTY_ID, lit_doc.id, LIT_AMOUNT, "lit"),
        ]
    )
    db_session.commit()


def _public_get_routes(client):
    """Every public GET route, from the live schema — never a hand-kept list.

    A hand-maintained list leaves the next new endpoint unprotected by
    construction, which is precisely how the /audits/federal leak survived.
    """
    schema = client.app.openapi()
    params = {
        "county_id": "001",
        "entity_id": str(COUNTY_ID),
        "country_id": str(COUNTRY_ID),
        "id": str(COUNTY_ID),
        "audit_id": "1",
        "period_id": "900",
        "document_id": "2392",
        "table_name": "audits",
        "record_id": "1",
        "job_id": "test-job-1",
        "slug": "nairobi-sentinel",
        "county_slug": "nairobi-sentinel",
        "sector": "health",
        "year": "2025",
        "fiscal_year": "FY2024/25",
        "question_id": "1",
        "category": "health",
        "term": "budget",
        "query": "budget",
    }
    # Required query parameters. Without these the route answers 422 and its
    # empty body looks exactly like a route that ran and leaked nothing — the
    # money-flow endpoints summed Audit.amount ungated for a whole task while
    # this sweep reported them clean.
    query_defaults = {
        "year": "FY2024/25",
        "fiscal_year": "FY2024/25",
    }

    urls, skipped = [], []
    for path, ops in schema.get("paths", {}).items():
        if "get" not in ops:
            continue
        if path.startswith(SKIP_PREFIXES):
            refused = client.get(path).status_code in (401, 403)
            skipped.append((path, AUTH_GATED if refused else "answers without a sign-in"))
            continue
        names = re.findall(r"\{(\w+)\}", path)
        missing = [n for n in names if n not in params]
        if missing:
            skipped.append((path, f"no fixture for {missing}"))
            continue
        url = path
        for n in names:
            url = url.replace("{" + n + "}", params[n])
        required_q = [
            q["name"]
            for q in ops["get"].get("parameters", [])
            if q.get("in") == "query" and q.get("required")
        ]
        unfillable = [q for q in required_q if q not in query_defaults]
        if unfillable:
            skipped.append((path, f"required query param {unfillable}"))
            continue
        if required_q:
            url += "?" + "&".join(f"{q}={query_defaults[q]}" for q in required_q)
        urls.append((path, url))
    return urls, skipped


def _sweep(client):
    """GET every public route.

    Returns ``(bodies, skipped, errored)``. ``errored`` holds routes that
    raised or answered non-2xx — those bodies carry no data, so finding no
    sentinel in them proves nothing. They are reported, never counted as clean.
    """
    urls, skipped = _public_get_routes(client)
    bodies, errored = {}, []
    for path, url in urls:
        try:
            r = client.get(url)
        except Exception as exc:  # a route that explodes cannot leak, but say so
            errored.append((path, f"{type(exc).__name__}: {exc}"))
            continue
        if not (200 <= r.status_code < 300):
            errored.append((path, f"HTTP {r.status_code}"))
            continue
        bodies[path] = r.text or ""
    return bodies, skipped, errored


# ── the sweep ──────────────────────────────────────────────────────────────
#
# One test, not five. Sweeping every public GET route costs ~60s, and running
# that once per assertion made the file take 5.5 minutes — a slow test gets
# excluded from the default run, and a regression test excluded from the
# default run protects nothing. Each property below keeps its own message.


def test_public_sweep_withholds_only_what_it_should(client, db_session, sentinels):
    from services.publication_gate import publishable_audit_criterion

    bodies, skipped, errored = _sweep(client)

    # 1. The sweep is meaningful. Guards against a vacuous pass: assertions
    #    about "appears nowhere" are trivially satisfied by hitting nothing.
    assert len(bodies) >= 20, (
        f"only {len(bodies)} routes answered 2xx — too narrow to prove "
        f"anything. skipped={skipped} errored={errored}"
    )
    _assert_more_tried_than_missed(bodies, skipped)
    # A route answering 4xx/5xx contributes no body, so "no sentinel found"
    # in it is not evidence. Keep that population small and visible.
    assert len(errored) <= len(bodies) // 2, (
        f"{len(errored)} of {len(bodies) + len(errored)} routes did not return "
        f"2xx, so most of the sweep proves nothing: {errored}"
    )
    # The money-flow endpoints sum Audit.amount; they must be genuinely covered.
    money_flow = [p for p in bodies if "money-flow" in p]
    assert len(money_flow) >= 3, (
        f"money-flow routes not covered by the sweep (got {money_flow}); "
        f"errored={[e for e in errored if 'money' in e[0]]}"
    )

    # 2. POSITIVE CONTROL, asserted before the negatives. A sourced figure must
    #    still reach the public; if it does not, every "appears nowhere" claim
    #    below is worthless. Do not weaken the negatives to make this pass.
    seen = [p for p, b in bodies.items() if _body_contains(b, LIT_AMOUNT)]
    assert seen, (
        "the publishable sentinel appeared on NO endpoint — the gate is "
        f"withholding sourced data, or the sweep is dead. "
        f"exercised={len(bodies)} skipped={len(skipped)} errored={errored}"
    )

    # 3. The withheld figure must not surface, in any rendering.
    leaks = [
        f"{p} leaked {hit!r}"
        for p, b in bodies.items()
        if (hit := _body_contains(b, DARK_AMOUNT))
    ]
    assert not leaks, "withheld figure served publicly:\n  " + "\n  ".join(leaks)

    # 4. Nor the finding text — it names an entity, which is the legal exposure.
    text_leaks = [p for p, b in bodies.items() if "dark sentinel finding" in b]
    assert not text_leaks, f"withheld finding text served publicly: {text_leaks}"

    # 5. Generalise past the sentinels to whatever is actually withheld.
    withheld = db_session.query(Audit).filter(~publishable_audit_criterion()).all()
    assert withheld, "no withheld rows in the fixture — this check would be vacuous"
    row_leaks = []
    for row in withheld:
        if row.amount is None or float(row.amount) == 0:
            continue  # collision-prone
        for path, body in bodies.items():
            if hit := _body_contains(body, Decimal(str(row.amount))):
                row_leaks.append(
                    f"audit id={row.id} amount={row.amount} on {path} ({hit!r})"
                )
    assert not row_leaks, "withheld rows served publicly:\n  " + "\n  ".join(row_leaks)

    # 6. Same fabricated dataset, second storage location: the hardcoded OAG
    #    JSON files, whose only citation is a bare domain.
    file_leaks = []
    for amount in sorted(_static_file_amounts()):
        for path, body in bodies.items():
            if amount in _PRINTED_INCOME_TARGETS.get(path, ()):
                continue
            if hit := _body_contains(body, amount):
                file_leaks.append(f"{path} served {hit!r} (from a hardcoded OAG file)")
    assert not file_leaks, (
        "hardcoded file figures served publicly:\n  "
        + "\n  ".join(sorted(set(file_leaks)))
    )

    # 7. Removing the numeric field is not enough — the prose quotes it.
    #    "Unexplained Consolidated Fund balance differences of KES 156.8 billion"
    prose = re.compile(r"KES\s*[\d,.]+\s*(?:billion|million|trillion|B|M|T)\b", re.I)
    prose_leaks = []
    for path, body in bodies.items():
        try:
            payload = json.loads(body)
        except (ValueError, TypeError):
            continue
        for field in ("basis_for_qualification", "emphasis_of_matter"):
            for item in _iter_strings(payload, field):
                if prose.search(item):
                    prose_leaks.append(f"{path} {field}: {item[:90]!r}")
    assert not prose_leaks, (
        "prose quoting an unpublishable KES figure:\n  " + "\n  ".join(prose_leaks)
    )


def test_only_public_routes_we_could_not_try_count_as_missed():
    bodies = {f"/api/v1/page-{n}": "{}" for n in range(88)}
    admin = [(f"/api/v1/admin/part-{n}", AUTH_GATED) for n in range(200)]
    _assert_more_tried_than_missed(bodies, admin + [("/api/v1/one", "no fixture for ['key']")])

    for why in ("no fixture for ['key']", "required query param ['q']", "answers without a sign-in"):
        missed = [(f"/api/v1/public-{n}", why) for n in range(88)]
        with pytest.raises(AssertionError, match=r"more public routes skipped \(88\) than exercised \(88\)"):
            _assert_more_tried_than_missed(bodies, admin + missed)


def test_a_public_route_cannot_hide_among_the_auth_gated(client, monkeypatch):
    """Listing public addresses as auth-gated must not make the sweep pass."""
    _, before = _public_get_routes(client)
    assert [p for p, why in before if why == AUTH_GATED], "no auth-gated route was seen"
    assert not [p for p, why in before if why == "answers without a sign-in"]

    monkeypatch.setitem(globals(), "SKIP_PREFIXES", ("/api/v1/",))
    urls, skipped = _public_get_routes(client)
    assert len(_untried(skipped)) > len(urls)
    with pytest.raises(AssertionError, match="more public routes skipped"):
        _assert_more_tried_than_missed(dict(urls), skipped)


# ── the specific leak this task closes ─────────────────────────────────────


def test_federal_audits_total_excludes_withheld_rows(client, sentinels):
    """Assert the count, not just absence, so a rename still trips the test."""
    r = client.get("/api/v1/audits/federal")
    assert r.status_code == 200, r.text
    d = r.json()

    assert d["total_amount_in_findings"] is None
    assert d["total_findings"] == 1, (
        f"expected only the sourced national finding, got {d['total_findings']}"
    )
    for f in d["findings"]:
        assert "dark sentinel" not in (f.get("finding") or "")


def test_federal_audits_reports_absent_total_as_null_not_zero(client, db_session):
    """With every federal finding withheld, the total is unknown — not 0.0."""
    from models import Audit

    # remove the sourced national finding, leaving only withheld ones
    db_session.query(Audit).delete()
    db_session.commit()

    d = client.get("/api/v1/audits/federal").json()
    assert d["total_amount_in_findings"] is None, (
        f"expected null, got {d['total_amount_in_findings']!r} — 0.0 reads as "
        "'the Auditor-General questioned nothing'"
    )
    assert d["total_amount_in_findings_reason"] is not None


def test_federal_audits_reports_what_it_withheld(client, sentinels):
    """A response that drops rows without saying so is the same defect."""
    d = client.get("/api/v1/audits/federal").json()
    assert d.get("withheld_findings") == 1, (
        f"expected withheld_findings=1, got {d.get('withheld_findings')!r}"
    )


def test_county_accountability_reports_absent_as_null_not_zero(client, sentinels):
    """`total_flagged_amount: 0.0` reads as 'nothing was flagged'. It is not.

    With only a withheld finding for this county, the honest answer is null
    plus a reason — never 0 (AUDIT_FINDINGS P1).
    """
    r = client.get(f"/api/v1/counties/{'001'}/accountability")
    assert r.status_code == 200, r.text
    d = r.json()
    total = d.get("total_flagged_amount")
    assert total != 0 and total != 0.0, (
        "absent flagged amount rendered as zero; expected null + reason"
    )
    assert d.get("withheld") is not None, "withheld count not reported"


# ── every row currently failing the predicate, not just the sentinels ──────


def test_no_row_failing_the_predicate_appears_anywhere(client, db_session, sentinels):
    """Generalises past the sentinels to whatever is actually withheld."""
    from services.publication_gate import publishable_audit_criterion

    withheld = (
        db_session.query(Audit).filter(~publishable_audit_criterion()).all()
    )
    assert withheld, "no withheld rows in the fixture — test would be vacuous"

    bodies, _, _ = _sweep(client)
    leaks = []
    for row in withheld:
        if row.amount is None or float(row.amount) == 0:
            continue  # collision-prone; skip
        for path, body in bodies.items():
            hit = _body_contains(body, Decimal(str(row.amount)))
            if hit:
                leaks.append(f"audit id={row.id} amount={row.amount} on {path} ({hit!r})")
    assert not leaks, "withheld rows served publicly:\n  " + "\n  ".join(leaks)


# ── Stage 0.2: the same fabricated dataset, stored in a second place ───────
#
# Gating the database closed one door. The identical figures also lived in
# two hand-written files, backend/data/reference/oag_national_audit_data.json
# (24 amounts, sum 3,313,000,000,000 — the same sum as the quarantined rows,
# 22 of 24 byte-identical) and oag_audit_data.json, whose only citation was
# the bare domain "https://www.oagkenya.go.ke".
#
# Issue #233 deleted both files: nothing reads them any more, and the API
# derives the headline from extracted findings instead. Their figures are
# frozen here — every KES amount >= 1M the old parser found in them at
# origin/main 5328d12, 35 values — so this guard keeps looking for them on
# every public endpoint rather than passing by finding nothing to look for.
_RETIRED_FILE_AMOUNTS = (
    "45000000.0",
    "85000000.0",
    "120000000.0",
    "300000000.0",
    "450000000.0",
    "650000000.0",
    "800000000.0",
    "950000000.0",
    "1200000000.0",
    "1400000000.0",
    "1800000000.0",
    "2100000000.0",
    "2500000000.0",
    "2700000000.0",
    "2900000000.0",
    "3200000000.0",
    "3400000000.0",
    "4600000000.0",
    "4800000000.0",
    "5300000000.0",
    "6200000000.0",
    "7200000000.0",
    "8400000000.0",
    "8675000000.0",
    "8700000000.0",
    "9100000000.0",
    "12300000000.0",
    "28300000000.0",
    "34200000000.000004",
    "47800000000.0",
    "156800000000.0",
    "589700000000.0",
    "981300000000.0",
    "1170000000000.0",
    "1200000000000.0",
)


#: Round amounts the retired files also held, which the Controller of Budget
#: really prints as counties' income targets for 2025/26 (county report, PDF pages
#: 36 and 37): Garissa 450M, Kajiado 1,400M, Marsabit's hospitals 120M, Nyamira's
#: hospitals 650M, Nyeri 800M. Any other match on this route still fails.
_PRINTED_INCOME_TARGETS = {
    "/api/v1/budget-records/counties": {
        Decimal(millions) * 1_000_000 for millions in (120, 450, 650, 800, 1_400)
    },
}


def _static_file_amounts():
    """Every KES figure the two retired OAG files held (see above)."""
    return {Decimal(v) for v in _RETIRED_FILE_AMOUNTS}


def test_the_retired_file_figures_are_still_looked_for(client):
    """Anti-vacuity for the leak test above: an emptied list would pass by
    finding nothing to look for."""
    amounts = _static_file_amounts()
    assert len(amounts) == 35, f"expected the 35 frozen figures, found {len(amounts)}"


def _iter_strings(node, field):
    """Yield every string under any occurrence of ``field`` in a payload."""
    if isinstance(node, dict):
        for k, v in node.items():
            if k == field:
                if isinstance(v, str):
                    yield v
                elif isinstance(v, list):
                    yield from (x for x in v if isinstance(x, str))
            else:
                yield from _iter_strings(v, field)
    elif isinstance(node, list):
        for v in node:
            yield from _iter_strings(v, field)


def test_federal_severity_histogram_agrees_with_its_own_finding_count(
    client, sentinels
):
    """A histogram describing rows the same response says are withheld."""
    d = client.get("/api/v1/audits/federal").json()
    by_sev = d.get("by_severity") or {}
    if not by_sev:
        return  # withholding it entirely is an acceptable answer
    assert sum(by_sev.values()) == d["total_findings"], (
        f"by_severity sums to {sum(by_sev.values())} but total_findings is "
        f"{d['total_findings']} — the same response contradicts itself"
    )


def test_a_finding_of_broken_glyphs_is_not_published(client, db_session, sentinels):
    """Text integrity (IMPLEMENTATION_PROMPT A.4).

    Audit 902's finding_text is 89.6% ``(cid:NN)`` tokens ending in the report's
    VISION statement — the PDF's cover page, not a finding.
    """
    from models import Audit

    entity_id = NATIONAL_ID
    db_session.add(
        Audit(
            entity_id=entity_id,
            period_id=900,
            finding_text="(cid:31)(cid:30)(cid:29)(cid:28)(cid:27)(cid:26) VISION Making a diff",
            severity=Severity.CRITICAL,
            source_document_id=2392,  # a document that DOES resolve
            amount=None,
            audit_year=2025,
            provenance=[{"amount_involved": "", "status": "pending"}],
            # Tier B (#137): a published finding cites a page.
            page_ref="p.409",
        )
    )
    db_session.commit()

    bodies, _, _ = _sweep(client)
    leaks = [p for p, b in bodies.items() if "(cid:" in b]
    assert not leaks, f"glyph-code finding text served publicly: {leaks}"


@pytest.fixture()
def unaudited_county(db_session, seed_country):
    """A county with no audit rows at all — the state of 46 of 47 in production."""
    county = Entity(
        id=902,
        country_id=seed_country.id,
        type=EntityType.COUNTY,
        canonical_name="Wajir County",
        slug="wajir-unaudited",
        meta={"county_code": "008"},
    )
    db_session.add(county)
    db_session.commit()
    return county


def test_absence_is_never_graded(client, sentinels, unaudited_county):
    """A county with no audit evidence must not be scored — least of all an A.

    46 of 47 counties have zero audit rows (only Homa Bay has one). The
    scorecard starts at 100 and subtracts penalties, so "no data" produces a
    near-perfect grade that reads as a clean bill of health.
    """
    d = client.get("/api/v1/counties/008/accountability").json()
    basis = d.get("evidence_basis")
    assert basis in ("no_findings_recorded", "no_publishable_findings"), (
        f"fixture did not reach the no-evidence path (basis={basis!r}); this "
        "test would prove nothing"
    )
    assert d.get("accountability_grade") is None, (
        f"evidence_basis={basis!r} but graded {d['accountability_grade']!r}"
    )
    assert d.get("accountability_score") is None, (
        f"evidence_basis={basis!r} but scored {d['accountability_score']!r}"
    )
    assert d.get("accountability_reason"), "no reason given for the absent grade"


def test_a_sourced_file_figure_would_still_publish(client, sentinels, tmp_path):
    """POSITIVE CONTROL for the file path.

    The file gate must reject *unsourced* files, not all files. Without this,
    deleting the feature entirely would satisfy every negative assertion above.
    """
    from services.publication_gate import file_source_provenance_failure

    assert file_source_provenance_failure({}) is not None
    assert (
        file_source_provenance_failure({"source": "https://www.oagkenya.go.ke"})
        is not None
    ), "a bare domain is a homepage, not a source document"
    assert (
        file_source_provenance_failure(
            {
                "source_url": (
                    "https://www.oagkenya.go.ke/wp-content/uploads/2026/05/report.pdf"
                ),
                "page_ref": "p. 14",
            }
        )
        is None
    ), "a file citing a real document and a page must still publish"


# ── aggregates: a sentinel absorbed into a sum is invisible to exact match ──
#
# The sweep above matches a withheld figure's exact rendering. That cannot see
# a withheld value added into a total: un-gating the money-flow endpoints makes
# their "Flagged" stage 123456789.07 + 987654321.01, which matches neither
# sentinel. Endpoints that aggregate need their arithmetic asserted, not their
# text searched.


def _flagged_stage(payload):
    """The 'Flagged' stage amount from a money-flow payload."""
    if isinstance(payload, list):
        payload = payload[0] if payload else {}
    for stage in (payload or {}).get("stages", []):
        if stage.get("stage") == "Flagged":
            return stage.get("amount")
    return None


@pytest.mark.parametrize(
    "url",
    [
        "/api/v1/counties/001/money-flow?year=FY2024/25",
        "/api/v1/audit/money-flow/national?year=FY2024/25",
        "/api/v1/money-flow/all-counties?year=FY2024/25",
    ],
)
def test_money_flow_publishes_no_flagged_total(
    client, sentinels, url
):
    r = client.get(url)
    assert r.status_code == 200, r.text
    flagged = _flagged_stage(r.json())
    assert flagged is None, f"{url} added audit amounts up to {flagged!r}"
