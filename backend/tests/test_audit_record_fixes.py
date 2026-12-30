"""What readers were shown wrongly, one test for each finding of the figures check."""
from models import Audit, Extraction, Severity
from test_audit_records import records  # noqa: F401  (a fixture)


def _with_extractions(db, records):  # noqa: F811
    document = records["docs"]["nat"]
    for audit in db.query(Audit).filter_by(source_document_id=document.id):
        payload = {"schema": "oag_blue_book/v1", "vote": 1066, "paragraph_no": int(audit.external_reference.split("P")[-1]),
                   "title": audit.provenance[0]["title"], "finding_text": audit.finding_text, "pdf_page": 246,
                   "heading": "Basis for Qualified Opinion", "opinion": "Qualified Opinion", "amounts": []}
        extraction = Extraction(source_document_id=document.id, page_number=246, extracted_json=payload,
                                extractor="oag_blue_book", confidence=0.9)
        db.add(extraction)
        db.flush()
        audit.extraction_id = extraction.id
    db.commit()


def test_e1_half_a_report_gives_no_national_summary(client, db_session, records):  # noqa: F811
    _with_extractions(db_session, records)
    records["docs"]["nat"].meta = {"extraction_stats": {"last_paragraph": 999, "missing_paragraphs": 0}}
    db_session.commit()
    body = client.get("/api/v1/audits/federal").json()
    assert body["headline"] is None
    assert body["headline_reason"] == "report_not_read_to_the_end"
    assert body["top_ministries"] == []


def test_e1_the_national_verdicts_are_the_auditors_own_counts(client, db_session, records):  # noqa: F811
    """Home said 1 disclaimer, 8 qualified and no adverse opinion."""
    _with_extractions(db_session, records)
    headline = client.get("/api/v1/audits/federal").json()["headline"]
    assert headline["accounts_by_verdict"] == {"clean": 301, "parts": 56, "wrong": 2, "unjudged": 3}


def test_e1_a_heading_the_report_prints_broken_still_counts(client, db_session, records):  # noqa: F811
    """One heading reads "E mphasis of Matter", which lost an office from the count."""
    _with_extractions(db_session, records)
    for extraction in db_session.query(Extraction):
        extraction.extracted_json = {**extraction.extracted_json, "heading": "E mphasis of Matter"}
    db_session.commit()
    headline = client.get("/api/v1/audits/federal").json()["headline"]
    assert headline["emphasis_of_matter"]["findings"] == 2


def test_e4_the_history_never_shows_the_assemblys_clean_opinion(client, db_session, records):  # noqa: F811
    records["add"]("Tana River County", "before", "OAG-CV-2023/2024-A4-P9", 9, "Late Bills", "Bills were late.",
                   year=2024, auditee="County Assembly of Tana River")
    row = db_session.query(Audit).filter_by(external_reference="OAG-CV-2023/2024-A4-P9").one()
    row.audit_opinion = "Unqualified"
    db_session.commit()
    history = client.get("/api/v1/counties/004/accountability").json()["audit_opinion_history"]
    assert {h.get("fiscal_year"): h["opinion"] for h in history}.get("2024/25") == "Adverse"
    assert "Unqualified" not in {h["opinion"] for h in history}


def test_e3_a_rejected_countys_score_counts_the_rejection(client, records):  # noqa: F811
    card = client.get("/api/v1/counties/004/accountability").json()
    assert -40 in [factor["points"] for factor in card["grade_factors"]]


def test_n55_the_county_list_gives_the_real_number_of_findings(client, records):  # noqa: F811
    """The map counted a list cut to ten."""
    for n in range(14):
        records["add"]("Nairobi City County", "exec", f"OAG-CV-2024/2025-E47-P{3000 + n}", 600, "Bills", "Late.",
                       Severity.CRITICAL if n < 2 else Severity.WARNING)
    county = next(c for c in client.get("/api/v1/counties").json() if c["name"].startswith("Nairobi"))
    assert county["audit_findings_count"] == 15
    assert county["audit_findings_serious"] == 2


def test_n57_findings_are_also_given_per_report_read(client, records):  # noqa: F811
    body = client.get("/api/v1/audit/trends").json()
    assert set(body["findings_per_report_per_year"]) == set(body["findings_per_year"])


def test_n60_counties_are_grouped_by_letter_not_ranked_in_ties(client, records):  # noqa: F811
    body = client.get("/api/v1/counties/accountability/comparison").json()
    graded = [c for c in body["counties"] if c["rank"] is not None]
    assert sum(g["count"] for g in body["groups"]) == len(graded)
    assert {code for g in body["groups"] for code in g["county_codes"]} == {c["county_code"] for c in graded}
    assert [g["grade"] for g in body["groups"]] == sorted(g["grade"] for g in body["groups"])


def test_a1_a_departments_whole_wage_bill_is_not_the_amount(client, records):  # noqa: F811
    records["add"](
        "State Department for Basic Education", "nat", "OAG-BB-2024/2025-V1066-P719", 246, "Non-Compliance with the One-Third Rule",
        "The statement of receipts and payments reflects compensation of employees amount of Kshs.7,993,113,605."
        " Review of records revealed that 181 employees earned a net salary of less than a third of their basic salary.")
    row = next(f for f in client.get("/api/v1/audits/federal").json()["findings"] if "One-Third" in f["finding"])
    assert row["amount_numeric"] is None


def test_money_and_audit_scores_use_the_same_letters():
    from services.grades import letter

    # Kericho's money score of 41.5 used to be a B-, and Tana River's 38.4 a C.
    assert [letter(s) for s in (75.8, 63.6, 41.5, 38.4)] == ["B", "C", "D", "F"]
