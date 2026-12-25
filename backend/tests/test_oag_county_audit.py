"""Gates on the OAG county-audit extractor.

`oag_county_audits` shipped with `parser_id=None` — "county report parser not
yet implemented" — so its documents were fetched, registered and never read.
The nightly said so every run: "no parser — fetch/register only". County
audit findings on the site therefore came from a hand-maintained fixture.

Every gate gets a test that makes it FIRE. These findings are the most
consequential data the site carries — an amount attributed to the wrong county
or fiscal year is a public accusation against the wrong government — so the
extractor refuses rather than guesses, and the refusals are what is pinned
here.

Fixture text is the real Homa Bay report (County-Assembly-of-Homa-Bay-2021-2022).
"""

import hashlib
from pathlib import Path

import pytest

from seeding.extractors.oag_county_audit import (
    OPINIONS,
    CountyAuditError,
    build_result,
    county_of,
    parse_amounts,
    parse_auditee,
    parse_fiscal_year,
    parse_opinion,
    severity_for,
)

KNOWN = {"homabay": "Homa Bay", "nairobi": "Nairobi", "taitataveta": "Taita Taveta"}

HEAD = """REPORT OF THE AUDITOR-GENERAL ON COUNTY ASSEMBLY OF HOMA BAY
FOR THE YEAR ENDED 30 JUNE, 2022
PREAMBLE
I draw your attention to the contents of my report which is in three parts:
"""

BODY = """REPORT ON THE FINANCIAL STATEMENTS
Basis for Qualified Opinion
1. Exchequer Releases
The statement receipts and payments for the year under review reflects total
exchequer releases of Kshs.1,122,267,322 which is at variance with the balance
of Kshs.1,177,145,243 resulting to an unreconciled variance of Kshs.54,877,921.
2. Compensation of Employees
The statement reflects Kshs.470,385,703 against an approved budget.
Other Matter
1. Budgetary Control and Performance
The statement reflects final receipts budget of Kshs.1,100,678,005.
REPORT ON LAWFULNESS AND EFFECTIVENESS IN USE OF PUBLIC RESOURCES
Basis for Conclusion
1. Finance Cost
Interest of Kshs.4,952,549 was charged.
"""


def pages(head=HEAD, body=BODY):
    return [(1, head), (2, body)]


class TestFieldParsers:
    def test_reads_the_auditee_from_the_title(self):
        assert parse_auditee(HEAD) == "County Assembly Of Homa Bay"

    def test_maps_an_assembly_and_a_government_to_the_same_county(self):
        """Two auditees, one county — both findings belong to Homa Bay."""
        assert county_of("County Assembly Of Homa Bay", KNOWN) == "Homa Bay"
        assert county_of("County Government Of Homa Bay", KNOWN) == "Homa Bay"

    def test_year_ended_30_june_2022_is_fy_2021_22(self):
        """Kenya's FY runs 1 Jul - 30 Jun; off-by-one files the wrong year."""
        assert parse_fiscal_year(HEAD) == "2021/2022"

    def test_reads_the_opinion_from_the_basis_heading(self):
        assert parse_opinion(BODY) == "Qualified"

    def test_captures_written_figures_only(self):
        amounts = parse_amounts("reflects Kshs.1,122,267,322 and Kshs 54,877,921.50")
        assert amounts == [1122267322.0, 54877921.50]

    def test_a_rounded_phrase_is_not_an_audited_amount(self):
        assert parse_amounts("about Kshs. 1.2 billion") == []

    @pytest.mark.parametrize(
        "opinion,severity",
        [("Adverse", "CRITICAL"), ("Disclaimer", "CRITICAL"),
         ("Qualified", "WARNING"), ("Unqualified", "INFO")],
    )
    def test_severity_follows_the_opinion(self, opinion, severity):
        assert severity_for(opinion) == severity


class TestHappyPath:
    def test_extracts_the_report_identity_and_findings(self):
        r = build_result(pages(), known_counties=KNOWN)
        assert r.county_name == "Homa Bay"
        assert r.fiscal_year_label == "2021/2022"
        assert r.opinion == "Qualified"
        assert len(r.findings) == 4

    def test_numbering_that_restarts_still_yields_unique_keys(self):
        """The bug this guards: part A's finding 1 and 'Other Matter' finding 1
        and part B's finding 1 are three different findings."""
        r = build_result(pages(), known_counties=KNOWN)
        keys = [(f.section, f.sub_section, f.paragraph_no) for f in r.findings]
        assert len(set(keys)) == len(keys) == 4

    def test_findings_carry_their_section_and_page(self):
        r = build_result(pages(), known_counties=KNOWN)
        first = r.findings[0]
        assert first.section == "A"
        assert first.sub_section.lower().startswith("basis for qualified")
        assert first.pdf_page == 2
        assert 1122267322.0 in first.amounts


class TestGatesFire:
    def test_refuses_a_document_with_no_auditee(self):
        with pytest.raises(CountyAuditError) as e:
            build_result(pages(head="SOME OTHER DOCUMENT\n"), known_counties=KNOWN)
        assert e.value.reason == "auditee_not_found"

    def test_refuses_an_auditee_that_is_not_a_known_county(self):
        """Rather than filing findings against a county that does not exist."""
        head = HEAD.replace("HOMA BAY", "ATLANTIS")
        with pytest.raises(CountyAuditError) as e:
            build_result(pages(head=head), known_counties=KNOWN)
        assert e.value.reason == "county_not_resolved"

    def test_refuses_a_report_that_does_not_state_its_year(self):
        head = HEAD.replace("FOR THE YEAR ENDED 30 JUNE, 2022", "UNDATED")
        with pytest.raises(CountyAuditError) as e:
            build_result(pages(head=head), known_counties=KNOWN)
        assert e.value.reason in ("auditee_not_found", "fiscal_year_not_found")

    def test_refuses_an_opinion_it_does_not_recognise(self):
        body = BODY.replace("Basis for Qualified Opinion", "Basis for Vibes Opinion")
        with pytest.raises(CountyAuditError) as e:
            build_result(pages(body=body), known_counties=KNOWN)
        assert e.value.reason == "opinion_not_recognised"

    def test_refuses_a_report_with_no_findings(self):
        body = "REPORT ON THE FINANCIAL STATEMENTS\nBasis for Qualified Opinion\nprose only.\n"
        with pytest.raises(CountyAuditError) as e:
            build_result(pages(body=body), known_counties=KNOWN)
        assert e.value.reason == "no_findings_extracted"

    def test_rejects_a_page_of_undecodable_glyphs_rather_than_publishing_mojibake(self):
        broken = "(cid:3)(cid:11)(cid:82)" * 60
        with pytest.raises(CountyAuditError) as e:
            build_result(pages(body=broken), known_counties=KNOWN)
        assert e.value.reason in ("opinion_not_recognised", "no_findings_extracted")

    def test_every_recognised_opinion_is_one_oag_issues(self):
        assert OPINIONS == ("Unqualified", "Qualified", "Adverse", "Disclaimer")


class TestUnreadableFiles:
    """OAG rotates its URLs; a 404 returns HTML saved with a .pdf name.

    Without a guard, pdfminer's "No /Root object!" propagates out of the
    extractor and aborts the whole audits run over one bad document. Found by
    pointing the extractor at a real dead OAG URL.
    """

    def test_a_non_pdf_quarantines_instead_of_raising(self, tmp_path):
        from seeding.extractors.oag_county_audit import read_pages

        bad = tmp_path / "404.pdf"
        bad.write_text("<html><body>Not Found</body></html>")
        with pytest.raises(CountyAuditError) as e:
            read_pages(bad)
        assert e.value.reason == "pdf_unreadable"

    def test_a_missing_file_is_reported_not_swallowed(self, tmp_path):
        from seeding.extractors.oag_county_audit import read_pages

        with pytest.raises(CountyAuditError) as e:
            read_pages(tmp_path / "absent.pdf")
        assert e.value.reason == "pdf_unreadable"


class TestConsolidatedVolumesAreRefused:
    """OAG publishes county audits in TWO shapes, and this parser reads one.

    Single-entity:  "REPORT OF THE AUDITOR-GENERAL ON COUNTY ASSEMBLY OF
                     HOMA BAY" — ~11 pages, one auditee. Handled.

    Consolidated:   "REPORT OF THE AUDITOR-GENERAL FOR THE COUNTY GOVERNMENTS
                     FOR THE FINANCIAL YEAR 2020/2021 VOLUME II - COUNTY
                     ASSEMBLIES" — 232 and 469 pages, all 47 counties behind a
                     "Code | County Assembly" table of contents. NOT handled.

    Verified against both real volumes. The distinction is "ON <entity>" versus
    "FOR THE COUNTY GOVERNMENTS", and getting it wrong would attribute every
    county's findings to whichever name the title regex happened to catch.
    Refusing is the correct behaviour until a consolidated parser exists.
    """

    CONSOLIDATED_HEAD = (
        "Enhancing Accountability\nREPORT\nOF\nTHE AUDITOR - GENERAL\nFOR\n"
        "THE COUNTY GOVERNMENTS\nFOR\nTHE FINANCIAL YEAR\n2020/2021\n"
        "VOLUME II - COUNTY ASSEMBLIES\n"
    )

    def test_a_consolidated_volume_is_refused_not_mis_attributed(self):
        with pytest.raises(CountyAuditError) as e:
            build_result(
                [(1, self.CONSOLIDATED_HEAD), (2, BODY)], known_counties=KNOWN
            )
        assert e.value.reason == "auditee_not_found"

    def test_the_single_entity_shape_is_still_accepted(self):
        """POSITIVE CONTROL — the refusal above is about shape, not strictness."""
        r = build_result(pages(), known_counties=KNOWN)
        assert r.county_name == "Homa Bay"


class TestConsolidatedVolumesViaBlueBook:
    """The consolidated volumes are read by the Blue Book machinery, taught
    two county-shaped forms.

    Verified against both real volumes:
        VOLUME I  (county executives, 469pp) -> 47 entities,  986 findings
        VOLUME II (county assemblies, 232pp) -> 47 entities,  512 findings

    Two things had to be learned, and each was failing CLOSED rather than
    producing garbage:

      1. parse_toc required a 4-digit vote ("1011 State Department ...");
         the county form numbers 1..47 with a period. It returned 0 entries.
      2. The chapter check confirmed a chapter by finding VOTE-nnnn in the
         page header. County volumes have no such line on ANY page (0 of 232),
         so every chapter was skipped "rather than mis-attributing findings".
    """

    def test_parse_toc_reads_the_county_sequence_form(self):
        from seeding.extractors.oag_blue_book import PageText, parse_toc

        toc = parse_toc([
            PageText(3, "Table of Contents\n"
                        "Introduction ................................ iii\n"
                        "1. County Assembly of Mombasa ............... 1\n"
                        "2. County Assembly of Kwale ................. 4\n", "pdfplumber"),
        ])
        assert toc == [(1, "County Assembly of Mombasa", 1),
                       (2, "County Assembly of Kwale", 4)]

    def test_a_roman_numeral_page_is_not_an_entity(self):
        """"Introduction ..... iii" is front matter, not a county."""
        from seeding.extractors.oag_blue_book import PageText, parse_toc

        toc = parse_toc([PageText(3, "Introduction ......... iii\n", "pdfplumber")])
        assert toc == []

    def test_the_vote_form_takes_precedence_over_the_county_form(self):
        """A national book's front matter can hold short numbered lists.

        Trying both patterns together would let "1. Introduction ..... 3"
        become an entity in a document that has real votes.
        """
        from seeding.extractors.oag_blue_book import PageText, parse_toc

        toc = parse_toc([
            PageText(2, "1. Introduction ....................... 3\n"
                        "1011 State Department for Basic Education ... 5\n", "pdfplumber"),
        ])
        assert toc == [(1011, "State Department for Basic Education", 5)]

    def test_a_chapter_is_confirmed_by_its_entity_heading(self):
        from seeding.extractors.oag_blue_book import _entity_in_head

        assert _entity_in_head(
            "County Assembly of Nairobi City",
            "COUNTY ASSEMBLY OF NAIROBI CITY\nREPORT ON THE FINANCIAL STATEMENTS",
        )

    def test_a_different_county_cannot_confirm_the_chapter(self):
        """The guard that keeps findings on the right county."""
        from seeding.extractors.oag_blue_book import _entity_in_head

        assert not _entity_in_head(
            "County Assembly of Kilifi", "COUNTY ASSEMBLY OF KISUMU\n"
        )

    def test_a_partial_name_cannot_confirm_the_chapter(self):
        from seeding.extractors.oag_blue_book import _entity_in_head

        assert not _entity_in_head("County Assembly of Kilifi", "COUNTY ASSEMBLY OF\n")


class TestShapeDispatch:
    """One dataset, two document shapes, one parser_id.

    The registry allows a single parser per dataset, and oag_county_audits
    holds both shapes. Without dispatch the consolidated volumes route to the
    single-entity parser, which refuses them — so the Blue Book work would
    have been correct and never actually run.
    """

    def test_a_consolidated_volume_is_recognised(self):
        from seeding.extractors.oag_county_audit import is_consolidated

        assert is_consolidated([(1, TestConsolidatedVolumesAreRefused.CONSOLIDATED_HEAD)])

    def test_a_single_entity_report_is_recognised(self):
        from seeding.extractors.oag_county_audit import is_consolidated

        assert not is_consolidated([(1, HEAD)])

    def test_detection_survives_the_line_broken_title(self):
        """The real volumes break the title across many lines:
        "REPORT\\nOF\\nTHE AUDITOR - GENERAL\\nFOR\\nTHE COUNTY GOVERNMENTS"."""
        from seeding.extractors.oag_county_audit import is_consolidated

        assert is_consolidated([(1, "REPORT\nOF\nTHE AUDITOR - GENERAL\nFOR\n"
                                    "THE COUNTY GOVERNMENTS\nFOR\n2020/2021\n")])


class TestWritePath:
    """Exercise the write, not just the parse.

    The extraction was verified thoroughly while the WRITE was broken:
    ``Extraction`` has no ``source_hash`` column, and passing one raises
    TypeError — copied from the Blue Book extractor, which records it
    elsewhere. Every parse test above passed against that code. Only calling
    extract_county_audit found it, which is the same lesson as the revenue
    fetch path: a test that enters below the break proves nothing about it.

    ``read_pages`` is stubbed rather than a PDF being synthesised, so this
    test is about the write and cannot fail for PDF-construction reasons.
    """

    def test_findings_become_extraction_rows(self, db_session, monkeypatch):
        from datetime import datetime, timezone

        from models import Country, DocumentType, Extraction, SourceDocument
        from seeding.config import SeedingSettings
        from seeding.extractors import oag_county_audit as mod

        monkeypatch.setattr(mod, "read_pages", lambda _p: pages())
        monkeypatch.setattr(mod, "_known_counties", lambda _s, **_kw: KNOWN)

        country = Country(
            name="Kenya", iso_code="KEN", currency="KES",
            timezone="Africa/Nairobi", default_locale="en-KE",
        )
        db_session.add(country)
        db_session.flush()
        doc = SourceDocument(
            title="County Assembly of Homa Bay 2021-2022",
            url="https://www.oagkenya.go.ke/x.pdf",
            publisher="Office of the Auditor-General",
            fetch_date=datetime.now(timezone.utc),
            doc_type=DocumentType.AUDIT,
            country_id=country.id,
            file_path=__file__,  # exists; content is stubbed above
            md5=hashlib.md5(Path(__file__).read_bytes()).hexdigest(),
        )
        db_session.add(doc)
        db_session.flush()

        before = db_session.query(Extraction).count()
        stats = mod.extract_county_audit(db_session, doc, SeedingSettings())
        db_session.flush()

        assert stats["created"] == 4
        assert stats["shape"] == "single_entity"
        assert stats["county"] == "Homa Bay"
        assert db_session.query(Extraction).count() == before + 4

        row = db_session.query(Extraction).order_by(Extraction.id.desc()).first()
        assert row.extractor == "oag_county_audit"
        assert row.extracted_json["schema"] == "oag_county_audit/v1"
        # The hash lives in the payload, because there is no column for it.
        assert row.extracted_json["source_hash"]

    def test_a_second_run_does_not_duplicate_rows(self, db_session, monkeypatch):
        """Idempotent: the nightly re-reads the same documents every night."""
        from datetime import datetime, timezone

        from models import Country, DocumentType, Extraction, SourceDocument
        from seeding.config import SeedingSettings
        from seeding.extractors import oag_county_audit as mod

        monkeypatch.setattr(mod, "read_pages", lambda _p: pages())
        monkeypatch.setattr(mod, "_known_counties", lambda _s, **_kw: KNOWN)

        country = Country(
            name="Kenya", iso_code="KEN", currency="KES",
            timezone="Africa/Nairobi", default_locale="en-KE",
        )
        db_session.add(country)
        db_session.flush()
        doc = SourceDocument(
            title="x", url="https://www.oagkenya.go.ke/y.pdf",
            publisher="Office of the Auditor-General",
            fetch_date=datetime.now(timezone.utc),
            doc_type=DocumentType.AUDIT, country_id=country.id, file_path=__file__,
            md5=hashlib.md5(Path(__file__).read_bytes()).hexdigest(),
        )
        db_session.add(doc)
        db_session.flush()

        mod.extract_county_audit(db_session, doc, SeedingSettings())
        db_session.flush()
        count = db_session.query(Extraction).count()

        again = mod.extract_county_audit(db_session, doc, SeedingSettings())
        db_session.flush()
        assert again["created"] == 0
        assert again["skipped"] == 4
        assert db_session.query(Extraction).count() == count


CONSOLIDATED_HEAD = (
    "REPORT\nOF\nTHE AUDITOR - GENERAL\nFOR\nTHE COUNTY GOVERNMENTS\nFOR\n"
    "2020/2021\n"
)


def consolidated_pages():
    return [(1, CONSOLIDATED_HEAD), (2, "...")]


class TestDelegatedVolumeIsNotReRead:
    """A volume the delegate has already extracted must not be re-read.

    Documents 2395 and 2396 are consolidated volumes, so their extraction
    rows were written by ``oag_blue_book``, under *that* extractor's id. The
    early-out at the top of ``extract_county_audit`` counts rows under
    ``oag_county_audit`` only, finds none, and reads every page of the PDF —
    101.3s and 74.2s in run 35299414702 — purely to rediscover that the Blue
    Book walk should handle it. ``extract_blue_book`` then skips on md5 and
    does nothing. The page read is the waste; the delegation is correct.

    The cheap pre-check reads the state the delegate already maintains
    (``doc.meta["extracted_md5"]``) under the key it already uses (the md5),
    so the two cannot drift. It must skip the read only when the delegate's
    work is known-current, never when the bytes have moved.
    """

    @staticmethod
    def _doc(db_session, *, md5, extracted_md5, delegate_rows, version="current"):
        """``version``: the walk version stamped beside ``extracted_md5``.

        "current" stamps this code's version. None stamps none, as every
        document extracted before the version existed carries.
        """
        from datetime import datetime, timezone

        from models import Country, DocumentType, Extraction, SourceDocument

        country = Country(
            name="Kenya", iso_code="KEN", currency="KES",
            timezone="Africa/Nairobi", default_locale="en-KE",
        )
        db_session.add(country)
        db_session.flush()
        doc = SourceDocument(
            title="Report of the Auditor-General on County Governments 2020-2021",
            url="https://www.oagkenya.go.ke/consolidated.pdf",
            publisher="Office of the Auditor-General",
            fetch_date=datetime.now(timezone.utc),
            doc_type=DocumentType.AUDIT,
            country_id=country.id,
            file_path=__file__,  # exists; content is stubbed
            md5=md5,
            meta={"extracted_md5": extracted_md5} if extracted_md5 else {},
        )
        if extracted_md5 and version is not None:
            from seeding.extractors import oag_blue_book as bb

            doc.meta = {
                **doc.meta,
                "extractor_version": (
                    bb.EXTRACTOR_VERSION if version == "current" else version
                ),
            }
        db_session.add(doc)
        db_session.flush()
        for n in range(delegate_rows):
            db_session.add(
                Extraction(
                    source_document_id=doc.id,
                    page_number=n + 1,
                    extracted_json={"schema": "oag_blue_book/v1"},
                    extractor="oag_blue_book",
                    confidence=0.90,
                )
            )
        db_session.flush()
        return doc

    @staticmethod
    def _spy_on_read(monkeypatch):
        """Record every read_pages call; return consolidated text."""
        from seeding.extractors import oag_blue_book as bb
        from seeding.extractors import oag_county_audit as mod

        reads = []

        def _read(path, *a, **kw):
            reads.append(path)
            return consolidated_pages()

        monkeypatch.setattr(mod, "read_pages", _read)
        # The delegate is imported at call time, so patch it on its module.
        delegations = []
        monkeypatch.setattr(
            bb,
            "extract_blue_book",
            lambda s, d, st: delegations.append(d.id)
            or {"created": 0, "existing": 986, "rejected_cid": 0,
                "votes_seen": 0, "skipped_unchanged": True},
        )
        return reads, delegations

    MD5 = "f82bd20b45bb54ca6857ddd93a6a16ec"

    def test_an_already_extracted_volume_is_not_re_read(
        self, db_session, monkeypatch
    ):
        """The 101.3s/74.2s page read, with nothing at the end of it."""
        from seeding.config import SeedingSettings
        from seeding.extractors import oag_county_audit as mod

        reads, _ = self._spy_on_read(monkeypatch)
        doc = self._doc(
            db_session, md5=self.MD5, extracted_md5=self.MD5, delegate_rows=986
        )

        stats = mod.extract_county_audit(db_session, doc, SeedingSettings())

        assert reads == [], (
            "read every page of a volume the delegate had already extracted "
            f"at md5 {self.MD5}"
        )
        assert stats["created"] == 0

    @pytest.mark.parametrize("md5", ["f82bd20b45bb54ca6857ddd93a6a16ec", "cfa6f5c4f517309aed1cf353e9086014"])
    def test_the_two_2020_21_volumes_keep_what_was_read_out_of_them(self, db_session, monkeypatch, md5):
        """Walk 5 would drop the heading behind 12 warnings and rename 19 findings' report."""
        from seeding.config import SeedingSettings
        from seeding.extractors import oag_county_audit as mod

        doc = self._doc(db_session, md5=md5, extracted_md5=md5, delegate_rows=512, version=3)
        reads, delegations = self._spy_on_read(monkeypatch)
        stats = mod.extract_county_audit(db_session, doc, SeedingSettings())
        assert (reads, delegations, stats["skipped"]) == ([], [], 512)

    @pytest.mark.parametrize("md5,version", [
        ("f82bd20b45bb54ca6857ddd93a6a16ec", 1), ("f82bd20b45bb54ca6857ddd93a6a16ec", 4),
        ("f82bd20b45bb54ca6857ddd93a6a16ec", 3.0), ("a" * 32, 3)])
    def test_no_other_old_reading_is_kept(self, md5, version):
        from types import SimpleNamespace

        from seeding.extractors import oag_blue_book as bb

        doc = SimpleNamespace(md5=md5, meta={"extracted_md5": md5, "extractor_version": version})
        assert not bb.extraction_is_current(doc)

    def test_a_republished_volume_is_still_re_read(self, db_session, monkeypatch):
        """New bytes at the same URL must be extracted, not skipped."""
        from seeding.config import SeedingSettings
        from seeding.extractors import oag_county_audit as mod

        reads, delegations = self._spy_on_read(monkeypatch)
        doc = self._doc(
            db_session,
            md5="0000000000000000000000000000beef",  # re-issued
            extracted_md5=self.MD5,
            delegate_rows=986,
        )

        mod.extract_county_audit(db_session, doc, SeedingSettings())

        # Handed to the delegate, which reads the pages itself.
        assert delegations == [doc.id], "a republished volume was skipped"
        assert reads == []

    def test_a_volume_with_no_md5_is_still_re_read(self, db_session, monkeypatch):
        """Fail closed: absent md5 is not evidence the work is current.

        ``doc.md5`` is nullable, and ``meta.get("extracted_md5")`` is None
        when unset — so a bare equality test reads None == None as "current"
        and skips a document nobody has ever extracted.
        """
        from seeding.config import SeedingSettings
        from seeding.extractors import oag_county_audit as mod

        reads, delegations = self._spy_on_read(monkeypatch)
        doc = self._doc(
            db_session, md5=None, extracted_md5=None, delegate_rows=986
        )

        mod.extract_county_audit(db_session, doc, SeedingSettings())

        assert delegations == [doc.id], "skipped a volume with no md5 to compare"
        assert reads == []

    def test_a_volume_an_older_walk_extracted_is_handed_back_to_it(
        self, db_session, monkeypatch
    ):
        """Same bytes, older walk: the delegate must see it again.

        The fast path above compared md5 only, so a fixed walk never reached
        documents 2395 and 2396. It skipped them here, before
        ``extract_blue_book`` could compare its version.
        """
        from seeding.config import SeedingSettings
        from seeding.extractors import oag_county_audit as mod

        _reads, delegations = self._spy_on_read(monkeypatch)
        doc = self._doc(
            db_session, md5=self.MD5, extracted_md5=self.MD5, delegate_rows=986,
            version=None,
        )

        mod.extract_county_audit(db_session, doc, SeedingSettings())

        assert delegations == [doc.id]

    def test_a_volume_the_delegate_owns_is_not_read_twice(
        self, db_session, monkeypatch
    ):
        """The delegate reads the pages itself. Reading them here first to
        re-learn that the volume is consolidated doubled the cost (101.3s and
        74.2s of reading for 2395 and 2396) on every re-extraction."""
        from seeding.config import SeedingSettings
        from seeding.extractors import oag_county_audit as mod

        reads, delegations = self._spy_on_read(monkeypatch)
        doc = self._doc(
            db_session, md5=self.MD5, extracted_md5=self.MD5, delegate_rows=986,
            version=None,
        )

        mod.extract_county_audit(db_session, doc, SeedingSettings())

        assert reads == []
        assert delegations == [doc.id]

    def test_a_volume_the_delegate_never_touched_is_read(
        self, db_session, monkeypatch
    ):
        """No delegate rows: the shape is genuinely unknown, so read it."""
        from seeding.config import SeedingSettings
        from seeding.extractors import oag_county_audit as mod

        reads, delegations = self._spy_on_read(monkeypatch)
        doc = self._doc(
            db_session, md5=self.MD5, extracted_md5=self.MD5, delegate_rows=0
        )

        mod.extract_county_audit(db_session, doc, SeedingSettings())

        assert len(reads) == 1, "skipped a volume with no extractions at all"
        assert delegations == [doc.id]
