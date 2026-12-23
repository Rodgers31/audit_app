"""The 2024/25 national report is read to its end, and only findings are kept."""
import copy
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from seeding.extractors import oag_blue_book as bb
from seeding.extractors import reviewed_proposals as rp
from seeding.extractors.oag_accounts import plain_name, same_issue
from seeding.extractors.oag_verdicts import (VerdictListError, count_verdicts, parse_county_verdicts,
                                             parse_national_verdicts, verdict_code)
from seeding.extractors.reconciliation import ReconciliationRequired


def page(number, text):
    return bb.PageText(number, text, "pdfplumber")


def finding(title, text=None):
    return SimpleNamespace(title=title, finding_text=text or title)


@pytest.mark.parametrize("title", [
    "Unresolved Prior Year Matters", "Unresolved Prior Year’s Matters", "Prior Year Matters",
    "Prior Years Audit Issues", "Prior Year Unresolved Issues",
])
def test_last_years_list_is_not_a_new_finding(title):
    assert bb.is_prior_year_note(finding(title))


@pytest.mark.parametrize("title", ["Unresolved Bank Reconciliation Items", "Prior Year Adjustments"])
def test_a_real_problem_about_an_earlier_year_is_kept(title):
    assert not bb.is_prior_year_note(finding(title))


def test_a_sentence_about_the_audit_is_not_a_finding():
    assert bb.is_reporting_statement(finding("x", "There were no material issues relating to lawfulness."))
    assert bb.is_reporting_statement(finding(
        "x", "As required by the World Bank, I report based on my audit that I have obtained all the information"))
    assert not bb.is_reporting_statement(finding(
        "x", "As required by the World Bank, I report based on my audit that I did not obtain the records"))


def test_a_long_office_name_in_the_contents_keeps_its_own_page():
    toc = bb.parse_toc([page(3, "\n".join([
        "1035 State Department for East African Community ........ 160",
        "1036 State Department for the Arid and Semi-Arid Lands and",
        "Regional Development ........ 163",
        "1041 Ministry of Defence ........ 175",
    ]))])
    assert [(code, printed) for code, _, printed in toc] == [(1035, 160), (1036, 163), (1041, 175)]


def test_the_table_of_earlier_problems_is_read_in_order():
    issues = bb.prior_year_issues(
        "Several issues remained unresolved: No. Audit Issue 1. Unsupported Imprests Balance"
        " 2. Lack of 3 Title Deeds 3. Pending Bills")
    assert [(i["no"], i["title"]) for i in issues] == [
        (1, "Unsupported Imprests Balance"), (2, "Lack of 3 Title Deeds"), (3, "Pending Bills")]
    assert bb.prior_year_issues("Several issues were raised.") == []


def test_the_same_problem_is_recognised_only_when_sure():
    assert same_issue("Pending Bills Payable", "Pending Bills")
    assert not same_issue("Bills", "Pending Bills")
    assert not same_issue("Unsupported Imprests", "Unsupported Payments of Allowances")


# --- the auditor's own lists ---------------------------------------------


def test_unqualified_is_clean_and_qualified_is_not():
    assert [verdict_code(w) for w in ("Unqualified", "Qualified Opinion", "Adverse", "Disclaimer", "?")] == [
        "clean", "parts", "wrong", "unjudged", None]


NATIONAL = [page(900, "Appendix A: Unmodified Opinion\nNO. MINISTRIES\n1. The National Treasury\n"
                      "2. State Department for\nEnergy\n890"),
            page(901, "Appendix B: Qualified Opinion\n1. State Department for Basic Education")]


def test_the_national_lists_are_read_with_wrapped_names():
    listed = parse_national_verdicts(NATIONAL)
    assert [(r.name, r.verdict, r.pdf_page) for r in listed] == [
        ("The National Treasury", "clean", 900), ("State Department for Energy", "clean", 900),
        ("State Department for Basic Education", "parts", 901)]
    assert count_verdicts(listed) == {"clean": 2, "parts": 1, "wrong": 0, "unjudged": 0}


def test_a_county_missing_from_the_list_is_refused():
    rows = " ".join(f"{n}. {n} County{chr(64 + n % 26 + 1)} Qualified" for n in range(1, 47))
    with pytest.raises(VerdictListError, match="47"):
        parse_county_verdicts([page(685, rows)])


def test_a_projects_loan_number_is_not_its_name():
    assert plain_name("The  National Treasury") == "The National Treasury"


# --- replacing the first reading -----------------------------------------


def _row(paragraph, text, severity="WARNING"):
    return SimpleNamespace(page_number=5, confidence=0.9, extracted_json={
        "vote": 1071, "paragraph_no": paragraph, "title": "T", "finding_text": text, "pdf_page": 5,
        "severity": severity})


@pytest.fixture()
def reviewed(monkeypatch, tmp_path):
    """A review of two old rows and three new ones, as a person would approve it."""
    old = [{"id": n, "payload": _row(n, f"old {n}").extracted_json, "page": 5, "confidence": 0.9}
           for n in (1, 2)]
    new = [_row(n, f"new {n}") for n in (1, 2, 3)]
    folder = tmp_path / "reviews"
    folder.mkdir()
    (folder / f"{rp.NATIONAL_FULL_READ}.json").write_text(json.dumps({
        "source_sha256": "a" * 64, "reason": "read to its end",
        "candidate_sha256": rp.candidate_digest(new),
        "reviewed_old_rows": sorted(rp.row_digest(r, rp.OLD_FIELDS) for r in old)}))
    monkeypatch.setattr(rp, "__file__", str(tmp_path / "reviewed_proposals.py"))
    proposal = {"extractor": "oag_blue_book", "source_sha256": "a" * 64, "retired_rows": [old[0]],
                "revised_rows": [{"id": 2, "before": old[1], "after": {}}]}
    return proposal, new


def test_the_reviewed_change_is_allowed(reviewed):
    proposal, new = reviewed
    review = rp.standing_review(proposal, new)
    assert review["review_id"] == rp.NATIONAL_FULL_READ and review["source_complete"] is True
    assert rp.standing_review(proposal, list(reversed(new)))  # order in the file means nothing


@pytest.mark.parametrize("change", ["file", "extractor", "new finding", "missing finding", "old row"])
def test_anything_else_still_waits_for_a_person(reviewed, change):
    proposal, new = copy.deepcopy(reviewed[0]), list(reviewed[1])
    if change == "file":
        proposal["source_sha256"] = "b" * 64
    elif change == "extractor":
        proposal["extractor"] = "oag_county_volume"
    elif change == "new finding":
        new[0] = _row(1, "new 1, reworded")
    elif change == "missing finding":
        new.pop()
    else:
        proposal["retired_rows"][0]["payload"]["finding_text"] = "a row nobody reviewed"
    assert rp.standing_review(proposal, new) is None


def test_the_stored_review_is_for_the_real_report():
    manifest = json.loads((Path(rp.__file__).parent / "reviews" / f"{rp.NATIONAL_FULL_READ}.json").read_text())
    assert manifest["source_sha256"] == bb._CLIPPED_EDITION_SHA256
    assert manifest["candidate_count"] == 1434
    assert len(set(manifest["reviewed_old_rows"])) == 813


def _document(db_session, seed_country, tmp_path):
    import hashlib
    from datetime import datetime, timezone
    from models import DocumentStatus, DocumentType, SourceDocument

    path = tmp_path / "report.pdf"
    path.write_bytes(b"%PDF-1.7\nreport\n%%EOF\n")
    doc = SourceDocument(
        country_id=seed_country.id, publisher="OAG", title="National", url="https://example.invalid/n.pdf",
        file_path=str(path), md5=hashlib.md5(path.read_bytes()).hexdigest(),
        fetch_date=datetime(2026, 12, 1, tzinfo=timezone.utc),
        doc_type=DocumentType.AUDIT, status=DocumentStatus.AVAILABLE)
    db_session.add(doc)
    db_session.commit()
    return doc, hashlib.sha256(path.read_bytes()).hexdigest()


def _extraction(doc, paragraph, text):
    from models import Extraction

    payload = {**_row(paragraph, text).extracted_json, "schema": "oag_blue_book/v1",
               "entity_name": "The National Treasury", "fiscal_year": "2024/2025", "amounts": []}
    return Extraction(source_document_id=doc.id, page_number=5, confidence=0.9,
                      extractor=bb.EXTRACTOR_ID, extracted_json=payload)


@pytest.mark.parametrize("listed", [True, False])
def test_the_gate_itself_uses_the_review_and_nothing_wider(
    db_session, seed_country, tmp_path, monkeypatch, listed
):
    from models import Extraction

    doc, sha256 = _document(db_session, seed_country, tmp_path)
    old = _extraction(doc, 1, "old words")
    db_session.add(old)
    db_session.commit()
    new = [_extraction(doc, 1, "new words"), _extraction(doc, 1000, "past the 999th paragraph")]
    folder = tmp_path / "reviews"
    folder.mkdir()
    (folder / f"{rp.NATIONAL_FULL_READ}.json").write_text(json.dumps({
        "source_sha256": sha256, "reason": "read to its end", "candidate_sha256": rp.candidate_digest(new),
        "reviewed_old_rows": [rp.row_digest({"payload": old.extracted_json}, rp.OLD_FIELDS)] if listed else []}))
    monkeypatch.setattr(rp, "__file__", str(tmp_path / "reviewed_proposals.py"))

    def replace():
        return bb.replace_extractions(db_session, doc, bb.EXTRACTOR_ID, new, key=bb.blue_book_row_key)

    if not listed:
        with pytest.raises(ReconciliationRequired):
            replace()
        assert db_session.query(Extraction).one().extracted_json["finding_text"] == "old words"
        return
    replace()
    db_session.commit()
    assert sorted(e.extracted_json["paragraph_no"] for e in db_session.query(Extraction)) == [1, 1000]
    assert doc.meta["last_reconciliation_review"]["review_id"] == rp.NATIONAL_FULL_READ


# ── a finding holds the whole paragraph, and nothing after it ────────
def _chapter(*lines, vote=1109):
    """One vote's chapter, read as the real report is."""
    contents = page(1, f"{vote} State Department for Water ........ 1\n1")
    return bb.parse_blue_book(
        [contents, page(2, "\n".join([f"STATE DEPARTMENT FOR WATER - VOTE {vote}",
                                      "REPORT ON THE FINANCIAL STATEMENTS", "Basis for Qualified Opinion",
                                      *lines, "1"]))], "")


@pytest.mark.parametrize("before, row, after", [
    ("Kwale County 100,539,475 94,033,049 (6,506,426)", "CWWDA 86,282,849 135,033,049 (48,750,200)",
     "Kilifi County 1,551,659,373 7,039 (1,551,652,334)"),
    ("Swedish Government (SIDA) 3,600,000,000 4,250,225,103 -650,225,103",
     "GOK- MOAL&D 800,000,000 664,158,243 135,841,757", "Total 5,692,500,000 6,286,308,397"),
    ("Secretary Administration 4 3 1", "HRM&D 8 11 (3)", "Finance 3 5 (2)"),
])
def test_a_table_row_in_capitals_does_not_end_the_finding(before, row, after):
    """Paragraphs 1430, 2038 and 2263 stopped in the middle of their tables."""
    end = "In the circumstances, the balance could not be confirmed."
    result = _chapter("1430. Unexplained Variances", "The table shows:", before, row, after, end,
                      "1431. Late Payments", "Payments were late.")
    first, second = result.findings
    assert first.finding_text == " ".join(["Unexplained Variances The table shows:", before, row, after, end])
    # The reader also forgot which section it was in, so the next one lost its level.
    assert (second.heading, second.sub_section) == ("Basis for Qualified Opinion", first.sub_section)


@pytest.mark.parametrize("heading", [
    "DONOR FUNDED PROJECT", "SUPPORT TO TVET LOAN NO. BMZ NO. 2016 67 211",
    "GLOBAL FUND HIV/AIDS PROJECT GRANT NUMBER KEN-H-TNT-2065"])
def test_a_projects_name_still_ends_the_finding(heading):
    result = _chapter("5. Late Payments", "Payments were late.", heading, "REPORT ON THE FINANCIAL STATEMENTS",
                      "Basis for Qualified Opinion", "6. Unsupported Payments", "No receipts.")
    assert [f.finding_text for f in result.findings] == [
        "Late Payments Payments were late.", "Unsupported Payments No receipts."]
    assert result.findings[1].sub_section == heading


@pytest.mark.parametrize("printed, meant", [
    ("Other M atter", "Other Matter"), ("Oth er Matter", "Other Matter"),
    ("Oth er Information", "Other Information"), ("E mphasis of Matter", "Emphasis of Matter")])
def test_a_heading_printed_with_a_stray_space_is_still_a_heading(printed, meant):
    result = _chapter("5. Late Payments", "Payments were late.", printed, "6. Dormant Loans", "No movement.")
    assert result.findings[0].finding_text == "Late Payments Payments were late."
    after = result.findings[1]
    assert (after.heading, bb.severity_for(after.heading, after.opinion)) == (meant, "INFO")


def test_a_report_title_printed_with_a_stray_space_is_not_a_projects_name():
    result = _chapter("5. Late Payments", "Payments were late.",
                      "REPOR T ON LAWFULNESS AND EFFECTIVENESS IN THE USE OF PUBLIC", "RESOURCES",
                      "Conclu sion", "6. Unsupported Payments", "No receipts.")
    assert result.findings[0].finding_text == "Late Payments Payments were late."
    assert result.findings[1].sub_section == result.findings[0].sub_section
    assert result.findings[1].subreport == "REPORT ON LAWFULNESS AND EFFECTIVENESS IN THE USE OF PUBLIC"


def test_a_lone_bracket_is_not_the_auditors_word():
    result = _chapter("5. Late Payments", "Payments were late.", "[", "Other Matter", "6. Loans", "No movement.")
    assert result.findings[0].finding_text == "Late Payments Payments were late."


def test_a_line_that_only_opens_the_next_paragraphs_is_not_a_finding():
    result = _chapter("1441. Voi Water Company", "The statement reflects a balance of Kshs.14,450,491,834.",
                      "The following observations were made;", "1442. Broken Pump",
                      "The following observations were made; it was broken.")
    assert [f.paragraph_no for f in result.findings] == [1442]
    assert [f.paragraph_no for f in result.statements] == [1441]


def test_a_number_the_auditor_used_twice_is_two_paragraphs():
    """The report goes 2079, 2080, 2081, 2080, 2081, 2082. The second 2081 was lost."""
    result = _chapter(
        "2080. Late Request", "It was late.", "2081. Budgetary Control", "Funds were not used.",
        "Other Information", "2080. There were no material issues relating to Other Information",
        "REPORT ON LAWFULNESS AND EFFECTIVENESS IN THE USE OF PUBLIC", "RESOURCES", "Basis for Conclusion",
        "2081. Delayed Approval", "The plan was approved late:", "1. in July", "2. in August",
        "2082. Late Bills", "Bills were late.")
    assert [(f.paragraph_no, f.number_used_again, f.title) for f in result.findings] == [
        (2080, False, "Late Request"), (2081, False, "Budgetary Control"),
        (2081, True, "Delayed Approval"), (2082, False, "Late Bills")]
    assert result.findings[2].finding_text == "Delayed Approval The plan was approved late: 1. in July 2. in August"
    first, second = (bb.finding_to_extracted_json(f, "2024/2025") for f in result.findings[1:3])
    assert "number_used_again" not in first and second["number_used_again"] is True


def test_a_number_used_twice_gets_its_own_key(db_session, seed_country, tmp_path):
    from models import Audit
    from seeding.config import SeedingSettings
    from seeding.domains.audits.loader import load_blue_book_extractions
    from seeding.types import DomainRunContext
    from services.audit_derived import _vote_number
    from services.audit_plain_words import finding_key, paragraph_number

    doc, _ = _document(db_session, seed_country, tmp_path)
    rows = [_extraction(doc, 2081, "Funds were not used."), _extraction(doc, 2081, "The plan was late.")]
    rows[1].extracted_json = {**rows[1].extracted_json, "title": "Delayed Approval", "number_used_again": True}
    db_session.add_all(rows)
    db_session.flush()
    load_blue_book_extractions(db_session, doc, SeedingSettings(), DomainRunContext(since=None, dry_run=False))
    references = [a.external_reference for a in db_session.query(Audit).order_by(Audit.extraction_id)]
    assert [r.rsplit("-", 1)[1] for r in references] == ["P2081", "P2081b"]
    assert [paragraph_number(r) for r in references] == [2081, 2081]
    assert _vote_number(references[0]) == _vote_number(references[1]) is not None
    url = "https://www.oagkenya.go.ke/wp-content/uploads/2026/05/AUDITOR-GENERALS-REPORT-ON-NATIONAL-GOVERNMENT-2024-2025.pdf"
    assert [finding_key(url, "p.667", r).split(":", 2)[2] for r in references] == ["p667:2081", "p667:2081b"]


def test_the_review_is_not_built_from_texts_that_stop_early_or_run_on():
    """The check reads the raw lines itself, so a fault in the reader shows."""
    from scripts.build_national_read_review import wrong_ends

    pages = [page(1, "1109 State Department for Water ........ 1\n1"), page(2, "\n".join([
        "STATE DEPARTMENT FOR WATER - VOTE 1109", "REPORT ON THE FINANCIAL STATEMENTS",
        "Basis for Qualified Opinion", "1. Variances", "The table shows:", "HRM&D 8 11 (3)", "Finance 3 5 (2)",
        "Oth er Matter", "2. Loans", "No movement.", "1"]))]
    result = bb.parse_blue_book(pages, "")
    assert wrong_ends(pages, result) == []
    whole = result.findings[0].finding_text
    for text, after in ((whole.replace(" HRM&D 8 11 (3) Finance 3 5 (2)", ""), "HRM&D 8 11 (3)"),
                        (whole.replace(" Finance 3 5 (2)", ""), "Finance 3 5 (2)"),
                        (whole + " Oth er Matter", "Oth er Matter"),
                        (whole.replace(" HRM&D 8 11 (3)", ""), "HRM&D 8 11 (3)")):
        result.findings[0].finding_text = text
        assert wrong_ends(pages, result) == [(2, 1, after)]


def test_a_county_volume_is_read_exactly_as_before():
    """Its findings are already stored, and this change must not replace them."""
    lines = [page(1, "\n".join(["Basis for Qualified Opinion", "5. Variances", "The table shows:",
                                 "HRM&D 8 11 (3)", "Finance 3 5 (2)", "Other M atter", "1"]))]
    findings, _ = bb.segment_chapter(lines, 1, "County Executive of Kwale", 1, 1, 0)
    assert findings[0].finding_text == "Variances The table shows:"
