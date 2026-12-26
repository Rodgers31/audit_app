"""Parser for the OAG consolidated national government report (Blue Book).

Document shape (verified against
``AUDITOR-GENERALS-REPORT-ON-NATIONAL-GOVERNMENT-2024-2025.pdf``, 915 pages):

* A table of contents mapping ``<vote> <entity> ..... <printed page>``.
* Printed page numbers as the last text line of each body page; printed
  page 1 begins after the roman-numeral front matter.
* Per-vote chapters headed ``ENTITY NAME - VOTE NNNN`` (the vote number
  sometimes wraps to the next line, or reads ``VOTE - NNNN``).
* Within a chapter: sub-reports (financial statements / lawfulness /
  internal controls), opinion lines (Unmodified/Qualified/Adverse/
  Disclaimer), headings (Basis for …, Emphasis of Matter, Other Matter),
  and numbered finding paragraphs ``N. Title`` with amounts written
  ``Kshs.1,234,567``.

Everything extracted is verbatim report text plus its page number — the
extractor never rewords a finding. One fingerprinted edition adds a visible
annotation where the publisher clipped a title.

Severity is mapped from the OAG's own structure, not from keywords:
paragraphs under a Basis for Adverse/Disclaimer heading are CRITICAL,
under Basis for Qualified/Basis for Conclusion are WARNING, and Emphasis
of Matter / Other Matter / Other Information context is INFO.

Text integrity (IMPLEMENTATION_PROMPT A.4): a page whose text is more
than 20% ``(cid:`` glyph codes carries an unmapped font. Such pages are
re-read via OCR when enabled; findings whose text still fails the check
are REJECTED at ingest, never stored (the old pipeline stored the cover
page of this very document as finding 902).
"""

from __future__ import annotations

import hashlib
import json
import logging
import math
import re
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Literal, Dict, List, Optional, Tuple

from ..isolated_parser import isolated

logger = logging.getLogger("seeding.extractors.oag_blue_book")

EXTRACTOR_ID = "oag_blue_book"  # recorded on every extractions row
#: The walk's version, stamped on the document beside ``extracted_md5``. Bump
#: it whenever a change to the walk changes what it would extract from bytes
#: it has already read: ``extract_blue_book`` re-reads a document whose stamp
#: differs, and replaces its rows (``replace_extractions``). A document with no
#: stamp was read by version 1.
#:
#: 2: paragraphs past 999, OAG's skipped numbers, prior-year tables, the
#:    appendix rule, and the clean-statement typos (FY2024/25 national book:
#:    813 rows, 329 of them table rows, became 1,882 findings).
#: 3: a standalone historical list after an unrelated finding is withheld
#:    from that finding; a prior-year finding still retains its own table.
#: 4: complete structural report headings, scoped clean statements, statutory
#:    reporting context and lowered inline fraction glyphs.
#: 5: marked historical table cells retain their own wrapped source glyphs.
#: 7 (FY2024/25 national edition only): an office whose name wraps in the
#:    contents keeps its own findings, last year's unresolved issues are a list
#:    of their own, and the auditor's standard statements are not findings.
EXTRACTOR_VERSION = 5
# Only this edition's rendering changes. Other editions retain their walk stamp.
_CLIPPED_EDITION_MD5 = "7e6a6850102a3cadcba38e1f7af9cae3"
_CLIPPED_EDITION_SHA256 = "d8c72b4fbda2c920f30f79b3e0554f9965165735d220a810e6ae3994e2dbf899"
_CLIPPED_MARKER = "[remaining title not visible in the publisher PDF]"
# Physical page, historical row, marked cell, visible title, clipped suffix.
# These prefixes were checked against rendered pages 266 and 691. Text from
# the preceding year's report is a separate citation, not a repair to this PDF.
_CLIPPED_ROWS = (
    (266, "10.", 13, "Delayed Completion of Pediatric Emergency Centre and Burns Management", "Centre"),
    (266, "17.", 27, "Proposed Establishment of a NEURpsychiatric National Teaching and", "Referral Hospital"),
    (691, "9.", 47, "Delayed Completion of the Construction of National Employment Promotion", "Centre"),
    (691, "10.", 49, "Delayed Completion of Construction of Occupational Safety and Health (OSH)", "Institute Phase 1"),
)


# What walk 3 read out of the two 2020/21 county volumes stands. Walk 5 was run
# over them on 25 December 2026 and its changes were held: 12 Uasin Gishu
# findings lost the heading that made them warnings, and 19 Meru findings moved
# under the next report's name. Before a later walk may replace these rows,
# compare what it reads with the two files, then take them out of this list.
_WALK_3_STANDS = frozenset({
    "f82bd20b45bb54ca6857ddd93a6a16ec",  # county executives, 986 findings
    "cfa6f5c4f517309aed1cf353e9086014",  # county assemblies, 512 findings
})


def _walk_version(doc) -> int:
    return 7 if doc.md5 == _CLIPPED_EDITION_MD5 else EXTRACTOR_VERSION

# ── text integrity ───────────────────────────────────────────────────
_CID_RE = re.compile(r"\(cid:\d+\)")
CID_REJECT_RATIO = 0.20


def cid_ratio(text: str) -> float:
    """Fraction of ``text`` occupied by ``(cid:NN)`` glyph codes."""
    if not text:
        return 0.0
    cid_chars = sum(len(m) for m in _CID_RE.findall(text))
    return cid_chars / len(text)


# ── document grammar ─────────────────────────────────────────────────
_TOC_WRAPPED_RE = re.compile(r"^\d{4}\s+[A-Z][^.]*$")
_TOC_RE = re.compile(r"^(\d{4})\s+(.+?)\s*\.{3,}\s*(\d+)\s*$")
#: The CONSOLIDATED COUNTY volumes number their entries 1..47 with a period,
#: not by 4-digit vote: "1. County Assembly of Mombasa ......... 1". Without
#: this, parse_toc returned 0 entries for Volume I (469pp, county executives)
#: and Volume II (232pp, county assemblies) — the two documents that carry
#: nearly all county audit data — so they were fetched and never read.
_TOC_COUNTY_RE = re.compile(r"^(\d{1,2})\.\s+(.+?)\s*\.{3,}\s*(\d+)\s*$")
_VOTE_RE = re.compile(r"VOTE\s*[-–]?\s*(\d{4})", re.IGNORECASE)
_SUBREPORT_RE = re.compile(
    r"(?:REPORT ON (?:THE (?:FINANCIAL|FINACIAL|REVENUE) STATEMENTS"
    r"|(?:THE )?LAWFULNESS AND (?:THE )?EFFECTIVENESS IN "
    r"(?:(?:THE )?USE OF|USE THE OF) PUBLIC RESOURCES\.?"
    r"|(?:THE )?EFFECTIVENESS OF INTERNAL CONTROLS?,? RISK MANAGEMENT"
    r"(?:,? AND GOVERNANCE)?)"
    r"|REPORT (?:ON|OF) OTHER LEGAL(?: AND (?:REGULATORY|REGULATIORY))? REQUIREMENTS)",
    re.IGNORECASE,
)
_OPINION_RE = re.compile(
    r"^(Unmodified|Unqualified|Qualified|Adverse|Disclaimer of) Opinion\s*$",
    re.IGNORECASE,
)
_HEADING_RE = re.compile(
    r"^(Basis for (?:Qualified|Adverse|Disclaimer of) Opinion"
    r"|Basis for (?:Qualified |Adverse |Disclaimer of )?Conclusion"
    r"|E\s*mphasis of Matter|Other Matter|Other Information"
    r"|(?:Unqualified |Qualified |Adverse )?Conclusion)\s*$",
    re.IGNORECASE,
)
#: Four digits: OAG numbers the national book's paragraphs continuously
#: across every vote, 1 to 2819 in FY2024/25. It does not restart them per vote.
_FINDING_START_RE = re.compile(r"^(\d(?:\s*\d){0,3})\s*\.\s+(\S.*)$")
#: Embedded glyph spacing may split a paragraph marker ("181 3.", "215 .").
#: A small step also tolerates genuine numbering gaps. A numbered list
#: inside a finding goes backwards, and a year at the start of a wrapped line
#: ("2019. The supplementary financing ...") lands far from the running number.
MAX_NUMBER_STEP = 3
_AMOUNT_RE = re.compile(r"Kshs?\.?\s*([\d][\d,]*(?:\.\d+)?)", re.IGNORECASE)
# "There were no material issues ...", and OAG's typos of it: "The were no
# material issues" (FY2024/25 p.488), "There were not material issues" (p.624).
_NO_ISSUE_RE = re.compile(
    r"^The(?:re)?\s+(?:was|were)\s+(?:no|not)\s+(?:material\s+)?issues?\b",
    re.IGNORECASE,
)
_QUALIFIED_CLEAN_RE = re.compile(
    r"\b(?:however|except|but|although|nevertheless|unsupported|irregular"
    r"|unconfirmed|missing|failure)\b", re.IGNORECASE
)
_CLEAN_STATEMENT_RE = re.compile(
    r"The(?:re)?\s+(?:was|were)\s+(?:no|not)\s+(?:material\s+)?issues?\s+"
    r"(?:(?:no material issues )?)(?:noted )?relating (?:to )?(?:Other Information"
    r"|(?:effectiveness of )?lawfulness and effectiveness in (?:the )?use of public resources"
    r"|(?:effectiveness of )?internal controls, (?:risk )?management (?:and|on) governance)\.?",
    re.IGNORECASE,
)
_CLEAN_FINANCIAL_RE = re.compile(
    r"The(?:re)?\s+(?:was|were)\s+(?:no|not)\s+(?:material\s+)?issues?\s+"
    r"noted during the audit of (?P<prefix>[^.;!?]*?)(?:financial|revenue) statements? of "
    r"(?P<subject>[^.;!?]+?)\.?", re.IGNORECASE,
)
_CLEAN_AUDITEE_NOUNS = frozenset({
    "project", "program", "programme", "state department", "commission",
    "scheme", "fund", "service", "services", "office", "ministry", "scheme fund",
    "schemes fund", "agency", "authority",
})


def _scope_words(text: str) -> str:
    return re.sub(r"^the(?:\s+|$)", "", " ".join(text.lower().split()))


def _is_clean_statement(body: str, entity: str, subsection: Optional[str]) -> bool:
    if _QUALIFIED_CLEAN_RE.search(body) or _AMOUNT_RE.search(body):
        return False
    # A source can leave a standalone backslash after the sentence; preserve
    # that glyph in the evidence while classifying only the complete sentence.
    classified = re.sub(r"\s+\\$", "", body)
    if _CLEAN_STATEMENT_RE.fullmatch(classified):
        return True
    financial = _CLEAN_FINANCIAL_RE.fullmatch(classified)
    if financial is None:
        return False
    # Match an auditee, never an arbitrary trailing clause after "of".
    scopes = {_scope_words(entity), _scope_words(subsection or "")}
    scopes.update(_scope_words(part) for part in re.split(r"\s+and\s+", entity, flags=re.IGNORECASE))
    prefix = _scope_words(financial["prefix"])
    subject = _scope_words(financial["subject"])
    subject_known = (subject in scopes | _CLEAN_AUDITEE_NOUNS
                     or any(scope.startswith(subject + " ") for scope in scopes))
    if not subject_known and " of " in subject:
        name, owner = subject.rsplit(" of ", 1)
        subject_known = (_scope_words(owner) in scopes and any(
            (" " + name + " ") in (" " + scope + " ") for scope in scopes))
    return (subject_known and prefix in {"", "receiver of revenue", "revenue"} | scopes)


def _paragraph_no(match) -> int:
    return int(re.sub(r"\s+", "", match.group(1)))
# The header of the table an "Unresolved Prior Year Matters" finding lists last
# year's issues in: "No. Audit Issues for 2023/2024", "No. Audit Issue".
_PRIOR_ISSUES_TABLE_RE = re.compile(r"^No\.?\s+Audit\s+Issues?\b", re.IGNORECASE)
# This is a standalone heading in the FY2024/25 Assemblies volume (PDF p.239),
# after paragraph 645's conclusion. It introduces a separate historical list,
# not paragraph 645's body. A finding about prior-year matters can instead own
# such a list as its evidence.
_PRIOR_ISSUES_LIST_RE = re.compile(
    r"^List of Unresolved Prior[\s\-–—]+Years? Matters:?\s*$", re.IGNORECASE
)
_PRIOR_YEAR_CONTEXT_RE = re.compile(r"\bprior[\s\-–—]+years?\b", re.IGNORECASE)
# Appendices (summary tables of opinions per MDA) follow the last chapter.
# Their numbered table rows are not findings — a chapter ends here. Only the
# HEADING ends it: "APPENDICES", "Appendix A: Unmodified Opinion". Findings
# cite the financial statements' appendices at the start of a line ("Appendix
# III to the financial statements discloses ..."), six times in the FY2024/25
# book, and each of those used to end its chapter there.
_APPENDIX_RE = re.compile(
    r"^(?:APPENDICES\s*$|Appendix\s+[A-Z0-9]{1,5}\s*[:–—-])", re.IGNORECASE
)
# An ALL-CAPS line inside a chapter marks a sub-entity (Consolidated Fund
# Services, donor-funded projects, …). Recorded for provenance fidelity.
_SUBSECTION_RE = re.compile(r"^[A-Z][A-Z0-9 ,'’:&()/.–-]{11,}$")
# A row of a table whose first cell is in capitals: "HRM&D 8 11 (3)",
# "CWWDA 86,282,849 135,033,049 (48,750,200)". It ends in two or more columns
# of numbers. So does "... LOAN NO. BMZ NO. 2016 67 211", which names a project.
_CAPITALS_TABLE_ROW_RE = re.compile(
    r"^(?!.*\b(?:NO|NOS|NUMBER)\b).*?(?:\s+(?:-\s?)?\(?\d{1,3}(?:,\d{3})*\)?){2,}$"
)
# Marks with no words, printed alone on a line: "[", "] ]]]", "\\".
_STRAY_MARKS_RE = re.compile(r"^[\[\]\\\s]+$")
#: Headings the national report sometimes prints with a space inside a word:
#: "Other M atter", "Conclu sion", "REPOR T ON LAWFULNESS AND ...".
_PRINTED_HEADINGS = {
    re.sub(r"\s", "", heading): heading for heading in (
        "Unmodified Opinion", "Unqualified Opinion", "Qualified Opinion", "Adverse Opinion",
        "Disclaimer of Opinion", "Basis for Qualified Opinion", "Basis for Adverse Opinion",
        "Basis for Disclaimer of Opinion", "Basis for Conclusion", "Basis for Qualified Conclusion",
        "Basis for Adverse Conclusion", "Basis for Disclaimer of Conclusion", "Emphasis of Matter",
        "Other Matter", "Other Information", "Conclusion", "Unqualified Conclusion",
        "Qualified Conclusion", "Adverse Conclusion",
        "REPORT ON THE FINANCIAL STATEMENTS",
        "REPORT ON EFFECTIVENESS OF INTERNAL CONTROLS, RISK MANAGEMENT",
        "REPORT ON LAWFULNESS AND EFFECTIVENESS IN USE OF PUBLIC",
        "REPORT ON LAWFULNESS AND EFFECTIVENESS IN THE USE OF PUBLIC",
    )
}


def _national_lines(lines: List[Tuple[int, str, str]]) -> List[Tuple[int, str, str]]:
    """Headings without their stray spaces, and no line that has only marks."""
    return [
        (page, _PRINTED_HEADINGS.get(re.sub(r"\s", "", line), line), method)
        for page, line, method in lines if not _STRAY_MARKS_RE.match(line)
    ]

# Kenya FY span in the source URL/filename: "…-2024-2025.pdf"
_FY_SPAN_RE = re.compile(r"(20\d{2})\s*[/_–-]\s*(20\d{2}|\d{2})")


@dataclass
class PageText:
    page_number: int  # 1-based PDF page number
    text: str
    method: Literal["pdfplumber", "ocr", "blank", "rejected"]
    layout_qualifications: List[dict] = field(default_factory=list)

    def __post_init__(self):
        if type(self.page_number) is not int or self.page_number < 1:
            raise ValueError("A positive physical PDF page is required")


@dataclass
class BlueBookFinding:
    vote: int
    entity_name: str  # from the TOC — the authoritative name
    paragraph_no: int
    title: str
    finding_text: str  # verbatim paragraph, title included
    pdf_page: int  # 1-based page where the paragraph starts
    printed_page: int
    subreport: Optional[str]
    opinion: Optional[str]
    heading: Optional[str]
    sub_section: Optional[str]
    amounts: List[float] = field(default_factory=list)
    method: str = "pdfplumber"
    report_kind: Optional[str] = None  # complete heading, unlike wrapped source label
    layout_qualifications: List[dict] = field(default_factory=list)
    #: The auditor gave an earlier paragraph this number too (FY2024/25, 2080
    #: and 2081). Without this the two would share one reference and one key.
    number_used_again: bool = False


@dataclass
class BlueBookResult:
    fiscal_year_label: Optional[str]  # "2024/2025"
    findings: List[BlueBookFinding]
    votes_seen: int
    rejected_cid: int  # findings rejected for failing text integrity
    ocr_pages: int
    skipped_votes: List[int] = field(default_factory=list)
    clean_statements: List[BlueBookFinding] = field(default_factory=list)
    #: "Unresolved Prior Year Matters": what the last audit raised and nobody
    #: fixed. A list about the past, not a new finding.
    prior_year_notes: List[BlueBookFinding] = field(default_factory=list)
    #: The auditor's standard sentences about the audit itself.
    statements: List[BlueBookFinding] = field(default_factory=list)

    @property
    def paragraph_numbers(self) -> List[int]:
        return sorted(
            f.paragraph_no
            for group in (self.findings, self.clean_statements, self.prior_year_notes, self.statements)
            for f in group
        )

    @property
    def missing_paragraphs(self) -> List[int]:
        """Numbers skipped between 1 and the last one read (national reports)."""
        numbers = self.paragraph_numbers
        return sorted(set(range(1, numbers[-1] + 1)) - set(numbers)) if numbers else []


# ── what is a finding, in a national report ──────────────────────────
_PRIOR_YEAR_NOTE_RE = re.compile(
    r"\bUnresolved\b.*\bPrior\b|\bPrior\b.*\bUnresolved\b"
    r"|^Prior[\s\-–—]+Years?\S*\s+(?:Audit\s+)?(?:Matter|Issue)s?\b",
    re.IGNORECASE,
)
#: "As required by <the lender>, I report based on my audit that I have obtained
#: all the information ...". Every project's section ends with one.
_REPORTING_STATEMENT_RE = re.compile(
    r"^(?:As required by\b.*\bI report\b"
    r"|.*\brequires that,? I report on the legal or regulatory requirements\b"
    r"|(?:Conclusion )?I do not express a conclusion on\b"
    r"|(?:Conclusion )?Because of the significance of the matter\S* described in the Basis for\b"
    r"|(?:Other Information )?There were no (?:material )?issues\b"
    # Paragraph 1441 names an office and a balance, and leaves the problems to
    # 1442 onward.
    r"|.*\bThe following observations were made\s*[;:]$)",
    re.IGNORECASE,
)
_DID_NOT_OBTAIN_RE = re.compile(r"\bdid not obtain\b", re.IGNORECASE)
_ISSUE_TABLE_HEAD_RE = re.compile(r"\bNo\.?\s+Audit\s+Issues?\b(?:\s+for\s+\d{4}/\d{4})?", re.IGNORECASE)


def is_prior_year_note(finding: "BlueBookFinding") -> bool:
    return bool(_PRIOR_YEAR_NOTE_RE.search(" ".join(finding.title.split())))


def is_reporting_statement(finding: "BlueBookFinding") -> bool:
    """A sentence about the audit, which tells a reader nothing went wrong.

    One that says the auditor "did not obtain" the information is kept: that is
    something going wrong.
    """
    text = " ".join(finding.finding_text.split())
    return bool(_REPORTING_STATEMENT_RE.match(text)) and not _DID_NOT_OBTAIN_RE.search(text)


def prior_year_issues(text: str) -> List[dict]:
    """The numbered rows of an unresolved-issues table, in order.

    Rows are taken by counting 1, 2, 3, so "18.1" and a year inside a title
    never start one. A note with no table returns an empty list; its sentence
    is then all the report says.
    """
    text = " ".join((text or "").split())
    head = _ISSUE_TABLE_HEAD_RE.search(text)
    if not head:
        return []
    text = _ISSUE_TABLE_HEAD_RE.sub(" ", text[head.start():])
    starts = []
    position, number = 0, 1
    while True:
        # "3." first. The report drops the full stop from some rows ("4 Failure
        # to ...") and, once, skips a number.
        match = None
        for wanted, stop in ((number, r"\."), (number, ""), (number + 1, r"\.")):
            if wanted == 1 and not stop:
                continue
            match = re.compile(rf"(?<![\d.])(?<!Lot )(?<!Phase )({wanted}){stop}\s+(?=[A-Z])").search(
                text, position
            )
            if match:
                break
        if not match:
            break
        starts.append(match)
        position, number = match.end(), int(match.group(1)) + 1
    issues = []
    for i, match in enumerate(starts):
        end = starts[i + 1].start() if i + 1 < len(starts) else len(text)
        title = " ".join(text[match.end():end].split())
        cut = _CLIPPED_MARKER in title
        issues.append({"no": int(match.group(1)), "title": title.replace(_CLIPPED_MARKER, "").strip(), "cut_off": cut})
    return issues


# ── severity mapping (OAG structure -> app enum) ─────────────────────
def severity_for(heading: Optional[str], opinion: Optional[str]) -> str:
    h = (heading or "").lower()
    o = (opinion or "").lower()
    if "adverse" in h or "disclaimer" in h or "adverse" in o or "disclaimer" in o:
        return "CRITICAL"
    if h.startswith("basis for"):
        return "WARNING"
    return "INFO"


# ── pure parsing over page text ──────────────────────────────────────
def parse_toc(pages: List[PageText]) -> List[Tuple[int, str, int]]:
    """(code, entity, printed_page) from the TOC pages (front matter).

    ``code`` is the 4-digit vote in a national Blue Book and the 1..47
    sequence number in a consolidated county volume.

    The two forms are tried in ORDER, not together: a national book's front
    matter can contain short numbered lists ("1. Introduction ..... 3") that
    the county pattern would happily match, so the county form is only
    consulted when the vote form found nothing. That keeps a document with
    real votes from picking up front-matter noise as entities.
    """

    def scan(pattern, wrapped_start=None) -> List[Tuple[int, str, int]]:
        out: List[Tuple[int, str, int]] = []
        for page in pages[:12]:  # TOC lives in the front matter
            pending = ""
            for line in page.text.split("\n"):
                line = line.strip()
                m = pattern.match(line) or (
                    pattern.match(f"{pending} {line}") if pending else None
                )
                if m:
                    out.append(
                        (int(m.group(1)), m.group(2).strip(), int(m.group(3)))
                    )
                pending = (
                    line if not m and wrapped_start and wrapped_start.match(line) else ""
                )
        return out

    # A long office name wraps, and its page number is then on the second line.
    # Votes 1036 and 1176 of the FY2024/25 report do. Missing one does not lose
    # its findings: it files them under the office before it, which is worse.
    return scan(_TOC_RE, _TOC_WRAPPED_RE) or scan(_TOC_COUNTY_RE)


def find_offset(pages: List[PageText]) -> Optional[int]:
    """0-based index of the page whose printed page number is 1."""
    for i, page in enumerate(pages[:40]):
        lines = [l.strip() for l in page.text.split("\n") if l.strip()]
        if lines and lines[-1] == "1":
            return i
    return None


def fiscal_year_from_url(url: str) -> Optional[str]:
    for m in _FY_SPAN_RE.finditer(url or ""):
        y1 = int(m.group(1))
        y2_raw = m.group(2)
        y2 = int(y2_raw) if len(y2_raw) == 4 else (y1 // 100) * 100 + int(y2_raw)
        if y2 == y1 + 1:
            return f"{y1}/{y2}"
    return None


def _entity_in_head(entity: str, head: str) -> bool:
    """Is ``entity`` the heading of this page?

    Compared on letters only, because the TOC and the chapter heading differ
    in case, spacing and punctuation ("County Assembly of Nairobi City" vs
    "COUNTY ASSEMBLY OF NAIROBI CITY"). Requires the WHOLE entity name, so
    "County Assembly of Kilifi" cannot confirm a chapter headed
    "County Assembly of Kisumu".
    """
    norm = lambda t: re.sub(r"[^a-z]", "", (t or "").lower())
    needle, hay = norm(entity), norm(head)
    return bool(needle) and needle in hay


def segment_chapter(
    pages: List[PageText],
    vote: int,
    entity_name: str,
    start_printed: int,
    end_printed: int,
    offset: int,
    *,
    finding_start_re=None,
    stop_at_appendix: bool = True,
    max_number_step: int = MAX_NUMBER_STEP,
    skip_prior_issue_tables: bool = True,
    clean_statements: Optional[List[BlueBookFinding]] = None,
    national: bool = False,
) -> Tuple[List[BlueBookFinding], int]:
    """Findings for one vote's chapter. Returns (findings, rejected_cid).

    The defaults are the national walk. Historical row counts are not a
    completeness oracle. Correction, 4 November 2026: paragraphs 215 and
    1813 are present on physical PDF pages 86 and 575; embedded glyph spacing
    previously hid their markers. Source-bound comparison must account for
    numbered findings and separately retained scoped clean statements.

    * ``finding_start_re``: up to four digits. OAG numbers paragraphs
      continuously across the whole book, to 2819. The three-digit pattern
      stopped at 999 (pdf p.312), after which the only numbered lines it could
      match were the 1, 2, 3 rows of prior-year tables: 329 of the 813 rows.
    * ``max_number_step``: tolerate a bounded numbering gap rather than ending
      a chapter. A numbered list inside a finding goes backwards, and a year opening a
      wrapped line ("2019. The supplementary ...") lands hundreds away from
      the running number, so neither passes. The four such lines in the year
      band 1990-2100 are all refused, and its 83 real paragraphs kept.
    * ``stop_at_appendix``: the end matter ("APPENDICES", "Appendix A:
      Unmodified Opinion") falls inside the LAST vote's page range, so the
      national walk still stops there. ``_APPENDIX_RE`` matches only that
      heading, not a finding that opens a line with "Appendix III to the
      financial statements ...". The county volumes turn it off: their
      chapter ends are fixed by the next chapter's heading.
    * ``skip_prior_issue_tables``: an "Unresolved Prior Year Matters" finding
      lists last year's issues as a table numbered 1, 2, 3 under a
      "No. Audit Issues for ..." header. Where the running paragraph numbers
      are low, those rows pass the continuity rule as body-less "findings",
      and the real findings after them then look like steps backwards and are
      dropped (FY2024/25 assemblies, Mombasa, p.14). With this on, numbered
      lines continuing the table's own 1, 2, 3 sequence stay in the prior-year
      finding's body. A separate "List of Unresolved Prior Years Matters"
      heading after an unrelated finding instead ends that finding and
      withholds the historical table. A structural heading resumes the walk;
      an unmarked low number is withheld because it could still be a row.
      This guards the low-numbered chapters where continuity alone cannot
      tell a table row from a paragraph.
    * ``national``: a table row in capitals does not end a paragraph, and a
      heading printed with a stray space is still a heading. Off for the county
      volumes: their findings are stored, and must be read as they were. So is
      a paragraph after a heading whose number the auditor had just used.
    """
    finding_start_re = finding_start_re or _FINDING_START_RE

    def starts_subsection(line: str) -> bool:
        return bool(
            _SUBSECTION_RE.match(line) and len(line.split()) >= 3
            and not line.upper().startswith("REPORT ON ")
            and not (national and _CAPITALS_TABLE_ROW_RE.match(line))
        )

    lines: List[Tuple[int, str, str]] = []  # (pdf_page_1based, line, method)
    for printed in range(start_printed, end_printed + 1):
        idx = offset + printed - 1
        if idx >= len(pages):
            break
        page = pages[idx]
        if page.method == "rejected":
            continue
        page_lines = page.text.split("\n")
        if page_lines and page_lines[-1].strip().isdigit():
            page_lines = page_lines[:-1]  # printed page number footer
        for l in page_lines:
            lines.append((idx + 1, l.strip(), page.method))
    if national:
        lines = _national_lines(lines)

    # Resolve complete standalone report headings before walking state. A
    # prefix is insufficient: wrapped narrative cites these same reports.
    # Require the next nonempty line to introduce an opinion/section (or a
    # numbered paragraph for the statutory report, which has no opinion).
    # Preserve the first source line as the existing subreport label.
    report_starts = {}
    joined_lines = []
    position = 0
    while position < len(lines):
        page, line, method = lines[position]
        candidate = line
        for end in range(position, min(position + 4, len(lines))):
            if end > position:
                candidate += " " + lines[end][1]
            complete = " ".join(candidate.split())
            if not _SUBREPORT_RE.fullmatch(complete):
                continue
            following = next((v[1] for v in lines[end + 1:] if v[1]), "")
            numbered = finding_start_re.match(following)
            following_heading = numbered.group(2) if numbered else following
            statutory = bool(re.match(r"REPORT (?:ON|OF) OTHER LEGAL", complete, re.IGNORECASE))
            preceding = next((v[1] for v in reversed(lines[:position]) if v[1]), "")
            numbered_section = bool(numbered and complete.isupper() and (
                not preceding or preceding.endswith(".") or preceding.isupper()))
            if (_OPINION_RE.fullmatch(following_heading) or _HEADING_RE.fullmatch(following)
                    or (statutory and numbered) or numbered_section):
                report_starts[len(joined_lines)] = ("statutory_reporting" if statutory else complete.upper())
                joined_lines.append((page, line, method))
                position = end + 1
                break
        else:
            # The historical-list heading has its own exact two-line grammar.
            if position + 1 < len(lines):
                candidate = f"{line} {lines[position + 1][1]}"
                if _PRIOR_ISSUES_LIST_RE.fullmatch(candidate):
                    joined_lines.append((page, candidate, method))
                    position += 2
                    continue
            joined_lines.append((page, line, method))
            position += 1
            continue
    lines = joined_lines

    findings: List[BlueBookFinding] = []
    rejected = 0
    subreport: Optional[str] = None
    report_kind: Optional[str] = None
    opinion: Optional[str] = None
    heading: Optional[str] = None
    sub_section: Optional[str] = None
    scope_context = ""
    last_subsection_index = -2
    cur: Optional[dict] = None
    prev_no: Optional[int] = None
    seen_numbers: set = set()
    table_next: Optional[int] = None  # next row number while inside a table
    detached_prior_list = False  # historical document scope, not a finding
    detached_rows = 0
    detached_max_row = 0

    page_layout = {p.page_number: p.layout_qualifications for p in pages}

    def append_line(line, page):
        cur["lines"].append(line)
        cur["body_pages"].add(page)

    def flush() -> None:
        nonlocal cur, rejected
        if cur is None:
            return
        body = " ".join(cur["lines"]).strip()
        cur_out, cur = cur, None
        if cid_ratio(body) > CID_REJECT_RATIO:
            rejected += 1
            logger.warning(
                "REJECTED finding (text integrity: %.0f%% cid) vote %s para %s p.%s",
                cid_ratio(body) * 100,
                vote,
                cur_out["no"],
                cur_out["page"],
            )
            return
        amounts: List[float] = []
        for raw in _AMOUNT_RE.findall(body):
            try:
                amounts.append(float(raw.replace(",", "")))
            except ValueError:
                pass
        # Keep scoped positive statements as source evidence, separately from
        # findings. Never discard an adverse qualification after a clean prefix.
        clean_body = body
        if _OPINION_RE.fullmatch(cur_out["title"]):
            clean_body = body[len(cur_out["title"]):].strip()
        clean = _is_clean_statement(clean_body, entity_name, cur_out["scope_context"])
        target = clean_statements if clean else findings
        if target is None:
            return
        target.append(
            BlueBookFinding(
                vote=vote,
                entity_name=entity_name,
                paragraph_no=cur_out["no"],
                title=cur_out["title"],
                finding_text=body,
                pdf_page=cur_out["page"],
                printed_page=cur_out["page"] - offset,
                subreport=subreport_of(cur_out),
                opinion=cur_out["opinion"],
                heading=cur_out["heading"],
                sub_section=cur_out["sub_section"],
                amounts=amounts,
                method=cur_out["method"],
                number_used_again=cur_out["used_again"],
                report_kind=cur_out["report_kind"],
                layout_qualifications=[dict(q) for page in sorted(cur_out["body_pages"])
                    for q in page_layout.get(page, [])
                    if " ".join(q["cell_text"].split()) in body],
            )
        )

    def subreport_of(c: dict) -> Optional[str]:
        return c["subreport"]

    for line_index, (pdf_page, line, method) in enumerate(lines):
        report_start = line_index in report_starts
        if not line:
            continue
        if skip_prior_issue_tables and _PRIOR_ISSUES_LIST_RE.fullmatch(line):
            if cur is None or not _PRIOR_YEAR_CONTEXT_RE.search(cur["title"]):
                flush()
                table_next = None
                detached_prior_list = True
                detached_rows = 0
                detached_max_row = 0
                sub_section = None
                continue
        if detached_prior_list:
            # Page breaks, repeated year headers and wrapped rows stay in the
            # historical list. A report/section heading resumes the walk.
            # Without one, a paragraph may resume only after at least one
            # historical row, when its number continues the chapter sequence
            # and is well beyond every row number seen in the list. Close
            # numbers remain ambiguous and are withheld rather than fabricated.
            row = finding_start_re.match(line)
            structural = (
                report_start
                or _OPINION_RE.match(line)
                or _HEADING_RE.match(line)
                or (stop_at_appendix and _APPENDIX_RE.match(line))
            )
            resumes_numbering = (
                row is not None
                and detached_rows > 0
                and prev_no is not None
                and prev_no < _paragraph_no(row) <= prev_no + max_number_step
                and _paragraph_no(row) > detached_max_row + max_number_step
                and prev_no - detached_max_row > max(20, 10 * max_number_step)
            )
            if not structural and not resumes_numbering:
                if row is not None:
                    detached_rows += 1
                    detached_max_row = max(detached_max_row, _paragraph_no(row))
                continue
            detached_prior_list = False
        if skip_prior_issue_tables and cur is not None:
            if _PRIOR_ISSUES_TABLE_RE.match(line):
                table_next = 1
                append_line(line, pdf_page)
                continue
            if table_next is not None:
                row = _FINDING_START_RE.match(line) or finding_start_re.match(line)
                if row and _paragraph_no(row) == table_next:
                    table_next += 1
                    append_line(line, pdf_page)
                    continue
                structural = (
                    row
                    or _HEADING_RE.match(line)
                    or report_start
                    or _OPINION_RE.match(line)
                )
                if not structural:
                    # A row that wrapped onto a second line. Still the table.
                    append_line(line, pdf_page)
                    continue
                table_next = None
        if stop_at_appendix and _APPENDIX_RE.match(line):
            break  # appendix tables are not findings
        if report_start:
            flush()
            subreport, opinion, heading = line, None, None
            report_kind = report_starts[line_index]
            continue
        if _OPINION_RE.match(line):
            flush()
            opinion = line
            continue
        if _HEADING_RE.match(line):
            flush()
            heading = line
            continue
        m = finding_start_re.match(line)
        if m:
            no = _paragraph_no(m)
            title = m.group(2).strip()
            # Paragraph numbering is continuous within a chapter. Accepting
            # only prev+1 (or the very first number seen) rejects numbered
            # list items inside a finding body masquerading as findings.
            is_next = prev_no is not None and prev_no < no <= prev_no + max_number_step
            is_first = prev_no is None
            # The auditor's own numbering slips back once: 2079, 2080, 2081,
            # then 2080 and 2081 again. Straight after a heading, that is a new
            # paragraph. Inside a paragraph, it is a list.
            is_repeat = (national and cur is None and prev_no is not None
                         and prev_no - max_number_step < no <= prev_no)
            if (is_next or is_first or is_repeat) and title and not title[0].islower():
                flush()
                used_again = no in seen_numbers
                seen_numbers.add(no)
                if _OPINION_RE.fullmatch(title):
                    opinion = title
                cur = {
                    "no": no,
                    "title": title,
                    "page": pdf_page,
                    "opinion": opinion,
                    "heading": heading,
                    "subreport": subreport,
                    "report_kind": report_kind,
                    "sub_section": sub_section,
                    "scope_context": scope_context,
                    "lines": [title],
                    "body_pages": {pdf_page},
                    "method": method,
                    "used_again": used_again,
                }
                prev_no = no
                continue
        if cur is not None:
            if starts_subsection(line):
                flush()
                sub_section = line
                scope_context = line
                last_subsection_index = line_index
                subreport, report_kind, opinion, heading = None, None, None, None
                continue
            append_line(line, pdf_page)
            if method == "ocr":
                cur["method"] = "ocr"
        elif starts_subsection(line):
            sub_section = line
            scope_context = (scope_context + " " + line
                             if last_subsection_index == line_index - 1 else line)
            last_subsection_index = line_index
            subreport, report_kind, opinion, heading = None, None, None, None
        elif (cur is None and last_subsection_index == line_index - 1
              and _SUBSECTION_RE.fullmatch(line)):
            scope_context += " " + line
            last_subsection_index = line_index

    flush()
    return findings, rejected


def parse_blue_book(pages: List[PageText], source_url: str) -> BlueBookResult:
    """Pure parse of a whole Blue Book given per-page text."""
    toc = parse_toc(pages)
    offset = find_offset(pages)
    fy = fiscal_year_from_url(source_url)
    if not toc or offset is None:
        logger.warning(
            "Blue Book structure not recognised (toc=%d entries, offset=%s) — "
            "extracting nothing rather than guessing",
            len(toc),
            offset,
        )
        return BlueBookResult(fy, [], 0, 0, 0)

    # Chapter page ranges: this entry's printed start to the next entry's
    # start - 1 (TOC order is document order).
    # County volumes number their chapters 1 to 47 and are read as before.
    national = toc[0][0] >= 1000
    all_findings: List[BlueBookFinding] = []
    rejected = 0
    skipped_votes = []
    clean_statements = []
    last_printed = len(pages) - offset
    for i, (vote, entity, start_printed) in enumerate(toc):
        end_printed = (
            toc[i + 1][2] - 1 if i + 1 < len(toc) else last_printed
        )
        # Verify the chapter really starts where the TOC says: the vote
        # number must appear in the first lines of the start page.
        idx = offset + start_printed - 1
        if idx >= len(pages):
            skipped_votes.append(vote)
            continue
        head = "\n".join(pages[idx].text.split("\n")[:3])
        m = _VOTE_RE.search(head)
        confirmed = bool(m) and int(m.group(1)) == vote
        if not confirmed:
            # Consolidated COUNTY volumes carry no VOTE-nnnn header at all
            # (0 of 232 pages in Volume II) — the chapter is headed by the
            # entity name instead. Confirm on that, so the check still proves
            # the chapter is the one the TOC promised rather than being
            # skipped for lacking a marker this document class never has.
            confirmed = _entity_in_head(entity, head)
        if not confirmed:
            skipped_votes.append(vote)
            logger.warning(
                "TOC says vote %s starts on printed page %s but the page "
                "header does not confirm it — skipping this chapter rather "
                "than mis-attributing findings",
                vote,
                start_printed,
            )
            continue
        findings, rej = segment_chapter(
            pages, vote, entity, start_printed, end_printed, offset,
            clean_statements=clean_statements, national=national,
        )
        all_findings.extend(findings)
        rejected += rej

    ocr_pages = sum(1 for p in pages if p.method == "ocr")
    result = BlueBookResult(fy, all_findings, len(toc), rejected, ocr_pages, skipped_votes, clean_statements)
    if national:
        result.prior_year_notes = [f for f in all_findings if is_prior_year_note(f)]
        rest = [f for f in all_findings if not is_prior_year_note(f)]
        result.statements = [f for f in rest if is_reporting_statement(f)]
        result.findings = [f for f in rest if not is_reporting_statement(f)]
    return result


# ── PDF I/O (thin, impure shell around the pure parser) ──────────────
def _has_only_background_operators(page) -> bool:
    """Reject painting instructions pdfplumber may omit from its objects.

    In particular shadings and pattern fills can draw visible information
    without producing a text/image/curve object. Only plain color, rectangle
    fill and harmless graphics state instructions can certify a background.
    """
    from pdfminer.pdfinterp import PDFContentParser
    from pdfminer.pdftypes import resolve1
    from pdfminer.psparser import PSEOF, PSKeyword, PSLiteral, literal_name

    expected_numbers = {b"g": 1, b"rg": 3, b"k": 4, b"re": 4}
    operands = []
    try:
        # PDFContentParser can consume an unterminated inline image/string
        # then signal EOF without emitting an object. Certify the entire raw
        # stream lexically first; no binary/string/inline-image syntax belongs
        # to this tiny background grammar. Parser EOF alone is not proof.
        token = re.compile(
            rb"(?:[-+]?(?:\d+(?:\.\d*)?|\.\d+)|/[A-Za-z0-9_]+|"
            rb"rg|re|gs|g|k|f\*?|q|Q)(?=[ \t\r\n\f]|$)"
        )
        for stream in page.page_obj.contents:
            raw = resolve1(stream).get_data()
            if len(raw) > 65536:
                return False
            raw = re.sub(rb"%[^\r\n]*", b" ", raw)
            position = 0
            while position < len(raw):
                if raw[position:position + 1] in b" \t\r\n\f":
                    position += 1
                    continue
                match = token.match(raw, position)
                if match is None:
                    return False
                position = match.end()
        parser = PDFContentParser(page.page_obj.contents)
        resources = resolve1(page.page_obj.resources) or {}
        states = resolve1(resources.get("ExtGState", {}))
        while True:
            try:
                _, item = parser.nextobject()
            except PSEOF:
                return not operands
            if not isinstance(item, PSKeyword):
                operands.append(item)
                continue
            op = item.name
            if op in expected_numbers:
                if len(operands) != expected_numbers[op] or any(
                    type(value) not in (int, float) or not math.isfinite(value)
                    for value in operands
                ):
                    return False
                if op != b"re" and any(not 0 <= value <= 1 for value in operands):
                    return False
            elif op == b"gs":
                if len(operands) != 1 or not isinstance(operands[0], PSLiteral):
                    return False
                state = resolve1(states[literal_name(operands[0])])
                # The actual FY2020/21 covers use this standard state. A
                # soft mask or transfer function could paint image evidence.
                allowed = {"Type", "AIS", "BM", "CA", "OP", "OPM", "SA", "SMask", "ca", "op"}
                if not isinstance(state, dict) or set(state) - allowed:
                    return False
                for key, value in state.items():
                    if key in ("Type", "BM", "SMask"):
                        if not isinstance(value, PSLiteral) or literal_name(value) != {
                            "Type": "ExtGState", "BM": "Normal", "SMask": "None"
                        }[key]:
                            return False
                    elif key in ("AIS", "OP", "SA", "op"):
                        if type(value) is not bool:
                            return False
                    elif type(value) not in (int, float) or not math.isfinite(value) or not 0 <= value <= 1:
                        return False
            elif op in (b"f", b"f*", b"q", b"Q"):
                if operands:
                    return False
            else:
                return False
            operands = []
    except (AttributeError, KeyError, TypeError, ValueError):
        return False


def _is_plain_background(page) -> bool:
    """Prove a page has no text, image, annotation or complex drawing.

    FY2020/21 back covers are a sole uniform filled rectangle. OCR correctly
    returns no text there; that is not an unreadable evidence page. Inspect
    the original page, even when the caller crops its text to the visible box.
    Scans, curves, lines, partial rectangles and unknown objects fail closed.
    """
    if page.annots or not _has_only_background_operators(page):
        return False
    objects = {kind: items for kind, items in page.objects.items() if items}
    if not objects:
        return True
    if set(objects) != {"rect"} or len(objects["rect"]) != 1:
        return False
    rect = objects["rect"][0]
    if rect.get("fill") is not True or rect.get("stroke") is not False:
        return False
    color = rect.get("non_stroking_color")
    components = color if isinstance(color, (tuple, list)) else [color]
    if len(components) not in (1, 3, 4) or any(
        type(value) not in (int, float) or not math.isfinite(value)
        or not 0 <= value <= 1 for value in components
    ):
        return False
    bounds = [rect.get(name) for name in ("x0", "top", "x1", "bottom")]
    if any(type(value) not in (int, float) or not math.isfinite(value) for value in bounds):
        return False
    # The actual covers leave a 0.159pt trim margin (less than one pixel at
    # the 200dpi OCR resolution). A small rectangle cannot certify the page.
    return all(abs(value - edge) <= 0.5 for value, edge in zip(bounds, page.bbox))


def _inline_fraction_chars(chars: list) -> list:
    """Align a lowered digit only inside a geometrically contiguous fraction.

    Some PDFs draw the denominator a few points below the slash's baseline.
    pdfplumber then sorts it into the next line. Use the original glyphs and
    their coordinates, never a guessed denominator or a text substitution.
    Parentheses/slash must share a baseline; every digit must sit between
    them, within half the surrounding font size. A separate line is excluded.
    The caller's raw glyphs remain unchanged.
    """
    result = list(chars)
    for start, opening in enumerate(chars):
        if opening.get("text") != "(":
            continue
        for end in range(start + 4, min(start + 16, len(chars))):
            group = chars[start:end + 1]
            text = "".join(c["text"] for c in group)
            if not re.fullmatch(r"\(\d+/\d+\)", text):
                continue
            anchors = [c for c in group if c["text"] in "(/)"]
            if any(type(c.get(key)) not in (int, float)
                   or not math.isfinite(c[key])
                   for c in group for key in ("top", "bottom", "x0", "x1", "size")):
                break
            baseline = sum(c["top"] for c in anchors) / len(anchors)
            size = min(c["size"] for c in anchors)
            if (size <= 0 or any(abs(c["top"] - baseline) > 1 for c in anchors)
                    or any(abs(c["top"] - baseline) > size / 2 for c in group)
                    or any(not -0.5 <= b["x0"] - a["x1"] <= 1.5
                           for a, b in zip(group, group[1:]))):
                break
            for index in range(start + 1, end):
                char = chars[index]
                delta = baseline - char["top"]
                if char["text"].isdigit() and abs(delta) > 3:
                    moved = dict(char)
                    for name in ("top", "bottom", "doctop"):
                        if name in moved:
                            moved[name] += delta
                    for name in ("y0", "y1"):
                        if name in moved:
                            moved[name] -= delta
                    result[index] = moved
            break
    return result


def _marked_cell_overlaps(chars: list) -> tuple:
    groups = {}
    for char in chars:
        mcid = char.get("mcid")
        if mcid is None:
            continue
        if type(mcid) is not int or mcid < 0:
            raise ValueError("Exact marked-content glyph identity required")
        if any(type(char.get(key)) not in (int, float)
               or not math.isfinite(char[key]) for key in ("x0", "x1", "top", "bottom")):
            raise ValueError("Finite marked-content glyph coordinates required")
        if not char.get("text", "").strip():
            continue
        groups.setdefault(mcid, []).append(char)
    bounds = {
        mcid: (min(c["x0"] for c in cell), max(c["x1"] for c in cell),
               min(c["top"] for c in cell), max(c["top"] for c in cell))
        for mcid, cell in groups.items()
    }
    overlaps = []
    for first, a in bounds.items():
        for second, b in bounds.items():
            # pdfplumber's default line tolerance can mix a wrapped cell's
            # trailing glyphs with the following row, even across a cell clip.
            if (a[2] + 3 < b[2] <= a[3] + 3
                    and max(a[0], b[0]) < min(a[1], b[1])):
                overlaps.append((first, second))
    return groups, overlaps


def _historical_table_text(source, chars: list, qualifications: list) -> Optional[str]:
    """Read overlapping historical cells by the PDF's own Table/TR/TD tags.

    This does not infer a missing word or row. Every emitted character remains
    in its original marked-content cell; surrounding prose keeps geometric
    reading order. An overlapping cell receives a visible-fidelity qualification
    because tagged embedded text alone cannot prove what the publisher rendered.
    """
    groups, overlaps = _marked_cell_overlaps(chars)
    if not overlaps:
        return None
    tree = getattr(source, "structure_tree", [])
    tables = []
    visited = 0

    def visit(nodes, depth=0):
        nonlocal visited
        if type(nodes) is not list or depth > 32:
            raise ValueError("Bounded PDF structure list required")
        for node in nodes:
            visited += 1
            if visited > 10000 or type(node) is not dict:
                raise ValueError("Bounded PDF structure nodes required")
            if node.get("type") == "Table":
                tables.append(node)
            visit(node.get("children", []), depth + 1)

    visit(tree)
    from pdfplumber.utils import chars_to_textmap

    def text_of(glyphs):
        return chars_to_textmap(glyphs).as_string if glyphs else ""

    def descendants(node, kind):
        result = []
        for child in node.get("children", []):
            if type(child) is not dict:
                raise ValueError("PDF table structure node required")
            if child.get("type") == kind:
                result.append(child)
            else:
                result.extend(descendants(child, kind))
        return result

    def cell_ids(node):
        ids = node.get("mcids", [])
        if type(ids) is not list or any(type(i) is not int or i < 0 for i in ids):
            raise ValueError("Exact marked-content cell identities required")
        result = list(ids)
        for child in node.get("children", []):
            if type(child) is not dict:
                raise ValueError("PDF table cell node required")
            result.extend(cell_ids(child))
        return result

    replacements = []
    assigned = set()
    for table_index, table in enumerate(tables):
        rows = descendants(table, "TR")
        cells = []
        for row in rows:
            children = row.get("children", [])
            if (type(children) is not list or len(children) != 2
                    or any(type(c) is not dict or c.get("type") not in ("TH", "TD")
                           for c in children)):
                cells = []
                break
            cells.append([cell_ids(c) for c in children])
        if not cells:
            continue
        texts = [[" ".join(text_of([c for c in chars if c.get("mcid") in ids]).split())
                  for ids in row] for row in cells]
        if not _PRIOR_ISSUES_TABLE_RE.match(" ".join(texts[0])):
            continue
        all_ids = [i for row in cells for cell in row for i in cell]
        if len(all_ids) != len(set(all_ids)) or assigned.intersection(all_ids):
            raise ValueError("A historical table cell has duplicate ownership")
        row_of = {i: row for row, pair in enumerate(cells) for cell in pair for i in cell}
        overflowing = {a for a, b in overlaps
                       if a in row_of and b in row_of and row_of[a] < row_of[b]}
        if not overflowing:
            continue
        if type(source.page_number) is not int or source.page_number <= 0:
            raise ValueError("Exact physical page number required")
        if (any(i not in groups for i in all_ids)
                or any(not re.fullmatch(r"\d+(?:\.\d+)*\.?", row[0]) or not row[1]
                       for row in texts[1:])):
            raise ValueError("Complete numbered historical cells required")
        selected = [c for c in chars if c.get("mcid") in row_of]
        top = min(c["top"] for c in selected)
        bottom = max(c["bottom"] for c in selected)
        if any(c.get("mcid") not in row_of and c.get("text", "").strip()
               and c["top"] < bottom and c["bottom"] > top for c in chars):
            raise ValueError("Historical table overlaps unrelated page content")
        if any(top < end and bottom > start for start, end, _, _ in replacements):
            raise ValueError("Historical tables overlap")
        for row_index, pair in enumerate(cells):
            for column, ids in enumerate(pair):
                if overflowing.intersection(ids):
                    qualifications.append({
                        "kind": "tagged_table_cell_overlap",
                        "pdf_page": source.page_number,
                        "table_index": table_index,
                        "row_label": texts[row_index][0],
                        "cell_mcids": list(ids),
                        "cell_text": texts[row_index][column],
                        "disposition": "qualified_embedded_text_visible_fidelity_unconfirmed",
                        "requires_human_review": True,
                    })
        assigned.update(all_ids)
        replacements.append((top, bottom, set(all_ids),
                             "\n".join(" ".join(row) for row in texts)))
    if not replacements:
        return None
    remaining = [c for c in chars if c.get("mcid") not in assigned]
    parts = []
    for top, _, _, table_text in sorted(replacements):
        before = [c for c in remaining if c["top"] < top]
        remaining = [c for c in remaining if c["top"] >= top]
        parts.extend((text_of(before), table_text))
    parts.append(text_of(remaining))
    return "\n".join(part for part in parts if part.strip())


def _page_text(source, *, qualifications=None) -> str:
    if qualifications is not None and type(qualifications) is not list:
        raise TypeError("Layout qualification list required")
    qualifications = qualifications if qualifications is not None else []
    chars = source.chars
    aligned = _inline_fraction_chars(chars)
    table_text = _historical_table_text(source, aligned, qualifications)
    if table_text is not None:
        return table_text
    if aligned == chars:
        return source.extract_text() or ""
    from pdfplumber.utils import chars_to_textmap

    return chars_to_textmap(
        aligned, layout_bbox=source.bbox,
        layout_width=source.width, layout_height=source.height,
    ).as_string


def read_pages(
    pdf_path: Path,
    *,
    ocr_enabled: bool,
    ocr_max_pages: int = 30,
    visible_only: bool = False,
) -> List[PageText]:
    """Per-page text with OCR fallback for unmappable-font pages.

    A page whose embedded text is empty or >20% ``(cid:`` is re-read via
    OCR (pdf2image + pytesseract) when enabled; if it still fails the
    integrity check it is marked ``rejected`` and contributes nothing. A page
    proven to have no content beyond a plain background is ``blank`` and
    needs no OCR; empty text alone does not establish that proof.

    ``visible_only`` drops glyphs drawn outside the page's box before reading.
    The FY2021/22 county volumes carry the PREVIOUS page's entire text
    positioned off-canvas (x from -523) on every odd page from 17 onward: 262
    of 546 pages in volume 1. pdfplumber reads invisible glyphs like any
    others, so each such page came back as two pages' text interleaved, with a
    "2 3" footer. Off by default, so the national Blue Book reads exactly as
    before.
    """
    import pdfplumber

    pages: List[PageText] = []
    ocr_used = 0
    with pdfplumber.open(pdf_path) as pdf:
        for i, page in enumerate(pdf.pages):
            source = page
            try:
                if visible_only:
                    source = page.within_bbox(page.bbox)
                qualifications = []
                text = _page_text(source, qualifications=qualifications)
                method = "pdfplumber"
                if not text.strip() and _is_plain_background(page):
                    method = "blank"
                elif not text.strip() or cid_ratio(text) > CID_REJECT_RATIO:
                    if ocr_enabled and ocr_used < ocr_max_pages:
                        ocr_text = _ocr_page(pdf_path, i + 1)
                        ocr_used += 1
                        # OCR observes the rendering, where an overlapping
                        # tagged cell may be clipped. It cannot silently remove
                        # the embedded source's visible-fidelity hold.
                        if (ocr_text.strip() and cid_ratio(ocr_text) <= CID_REJECT_RATIO
                                and not qualifications):
                            text, method = ocr_text, "ocr"
                        else:
                            method = "rejected"
                    else:
                        method = "rejected"
                pages.append(PageText(page_number=i + 1, text=text, method=method,
                                      layout_qualifications=qualifications))
            finally:
                # Only text survives this iteration. Retaining hundreds of
                # Page layout/glyph caches can exhaust a bounded PDF worker.
                try:
                    if source is not page:
                        source.close()
                finally:
                    page.close()
    n_rej = sum(1 for p in pages if p.method == "rejected")
    if n_rej:
        logger.info(
            "%d/%d pages unreadable (no text or unmapped fonts%s)",
            n_rej,
            len(pages),
            "" if ocr_enabled else "; OCR disabled",
        )
    return pages


read_pages = isolated("pdf_path", types=(PageText,))(read_pages)


def _ocr_page(pdf_path: Path, page_number: int) -> str:
    from ..native_ocr import read_page

    try:
        return read_page(pdf_path, page_number)
    except Exception as exc:
        logger.warning("OCR failed on page %d: %s", page_number, exc)
        return ""


# ── Extraction-row writer (the Layer-3 output) ───────────────────────
def finding_to_extracted_json(f: BlueBookFinding, fy: Optional[str]) -> dict:
    payload = {
        "schema": "oag_blue_book/v1",
        "vote": f.vote,
        "entity_name": f.entity_name,
        "fiscal_year": fy,
        "paragraph_no": f.paragraph_no,
        "title": f.title,
        "finding_text": f.finding_text,
        "pdf_page": f.pdf_page,
        "printed_page": f.printed_page,
        "subreport": f.subreport,
        "opinion": f.opinion,
        "heading": f.heading,
        "sub_section": f.sub_section,
        "severity": severity_for(f.heading, f.opinion),
        "amounts": f.amounts,
        "extraction_method": f.method,
    }
    if f.layout_qualifications:
        payload["layout_qualifications"] = [dict(q) for q in f.layout_qualifications]
    if f.number_used_again:
        payload["number_used_again"] = True
    if f.report_kind == "statutory_reporting":
        # Statutory reporting observations are retained verbatim and labelled
        # neutral. An earlier subreport's adverse opinion cannot leak here.
        payload["observation_type"] = "statutory_reporting"
    return payload


def source_hash_of(extracted_json: dict) -> str:
    """sha256 over the canonical JSON — lets anyone re-check the row."""
    canonical = json.dumps(extracted_json, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


class ExtractionStillReferenced(RuntimeError):
    """A row a re-extraction would remove is cited by something besides audits."""


class EmptyReExtraction(RuntimeError):
    """A re-read found no finding in a document that has rows. Refused."""


#: Rows per ``IN (...)``. SQLite, which the tests run on, caps a statement at
#: 999 parameters.
_CHUNK = 500


def _chunks(ids: List[int]):
    for i in range(0, len(ids), _CHUNK):
        yield ids[i : i + _CHUNK]


def extraction_is_current(doc) -> bool:
    """Has this version of the walk already read these exact bytes?

    Fails closed. A missing md5 on either side, or a version stamp that is not
    exactly this walk's, means "re-read". ``True == 1`` in Python, so the
    stamp's type is checked, not only its value. The one exception is a volume
    whose earlier reading was compared with this walk's and kept.
    """
    meta = doc.meta or {}
    version = meta.get("extractor_version")
    return bool(
        doc.md5
        and meta.get("extracted_md5") == doc.md5
        and type(version) is int
        and (version == _walk_version(doc) or version == 3 and doc.md5 in _WALK_3_STANDS)
    )


def blue_book_row_key(payload: dict) -> tuple:
    """What makes two extractions of one document the same finding.

    Not the page: a re-issued PDF can move a paragraph to another page. The
    walk emits paragraph numbers in strictly increasing order within a vote,
    so the key is unique among the rows it writes.
    """
    return (payload.get("vote"), payload.get("paragraph_no"), payload.get("title"))


def replace_extractions(session, doc, extractor_id: str, rows: list, key, *, review=None) -> dict:
    """Atomically reconcile a validated candidate, preserving evidence on failure."""
    from .reconciliation import lock_reconciliation_source

    lock_reconciliation_source(session, doc)
    with session.begin_nested():
        session.refresh(doc)
        return _replace_extractions(session, doc, extractor_id, rows, key, review=review)


def _replace_extractions(session, doc, extractor_id: str, rows: list, key, *, review=None) -> dict:
    """Make ``doc``'s rows from ``extractor_id`` exactly ``rows``.

    ``audits.extraction_id`` is a foreign key, so the old way (delete every
    row, insert the new ones) failed on Postgres whenever a finding had been
    published from the document. The rows are reconciled instead, by
    ``key(extracted_json)``:

    * an old row with a new row's key is UPDATED in place. It keeps its id, so
      the audit that cites it keeps citing it, and the loader then rewrites
      that audit from the new payload.
    * a new row with no old match is inserted.
    * revisions and retirements require a source-checked review bound to the
      exact old rows, incoming rows and source file (reconciliation.py).
      Automatic runs preserve existing evidence when these disagree.

    Audits are the only facts loaded from these rows. If any other table
    cites a row that would be removed, nothing is changed and
    ``ExtractionStillReferenced`` is raised. Deleting evidence a published
    figure stands on is not this function's decision.

    Returns counts, plus the ids of inserted rows as ``fresh_extraction_ids``
    (the loader skips its confirming SELECT for rows created in this
    transaction).
    """
    from models import Audit, Base, Extraction
    from sqlalchemy import func, select

    from .reconciliation import validate_candidates, require_review, row_changed

    validate_candidates(doc, extractor_id, rows, key)
    old = (
        session.query(Extraction)
        .filter(
            Extraction.source_document_id == doc.id,
            Extraction.extractor == extractor_id,
        )
        .order_by(Extraction.id)
        .populate_existing()
        .with_for_update()
        .all()
    )
    by_key: Dict[tuple, list] = {}
    for row in old:
        by_key.setdefault(key(row.extracted_json or {}), []).append(row)

    matched: List[Tuple[object, object]] = []
    inserted: list = []
    for new in rows:
        candidates = by_key.get(key(new.extracted_json or {}))
        if candidates:
            matched.append((candidates.pop(0), new))
        else:
            inserted.append(new)
    vanished = [r for group in by_key.values() for r in group]
    vanished_ids = [r.id for r in vanished]

    # Other domains may cite either a retired row or a revised payload. This
    # function owns neither decision on their behalf, even with a review.
    affected_ids = vanished_ids + [r.id for r, new in matched if row_changed(r, new)]
    # Refuse before changing anything.
    for table in Base.metadata.sorted_tables:
        if table.name == Audit.__tablename__:
            continue
        for fk in table.foreign_keys:
            if fk.column.table.name != Extraction.__tablename__:
                continue
            cited = sum(
                session.execute(
                    select(func.count())
                    .select_from(table)
                    .where(fk.parent.in_(chunk))
                ).scalar_one()
                for chunk in _chunks(affected_ids)
            )
            if cited:
                raise ExtractionStillReferenced(
                    f"{table.name}.{fk.parent.name} cites {cited} of the "
                    f"{len(affected_ids)} {extractor_id} row(s) document {doc.id} "
                    "would change; nothing was replaced"
                )

    require_review(session, doc, extractor_id, old, rows, matched, vanished, review)

    # Through the ORM, not a bulk DELETE: a bulk delete leaves the deleted
    # audits live in the session, where the loader would meet them again.
    audits_removed = 0
    for chunk in _chunks(vanished_ids):
        for audit in session.query(Audit).filter(Audit.extraction_id.in_(chunk)):
            session.delete(audit)
            audits_removed += 1
    session.flush()
    for row in vanished:
        session.delete(row)
    session.flush()

    def same_confidence(a, b) -> bool:
        # Numeric column: it reads back as Decimal("0.90"), never == 0.9.
        return (a is None) == (b is None) and (a is None or float(a) == float(b))

    updated = 0
    for row, new in matched:
        changed = False
        for attr in ("extracted_json", "page_number"):
            if getattr(row, attr) != getattr(new, attr):
                setattr(row, attr, getattr(new, attr))
                changed = True
        if not same_confidence(row.confidence, new.confidence):
            row.confidence = new.confidence
            changed = True
        updated += changed
    for new in inserted:
        session.add(new)
    session.flush()

    return {
        "kept": len(matched) - updated,
        "updated": updated,
        "inserted": len(inserted),
        "removed": len(vanished),
        "audits_removed": audits_removed,
        "fresh_extraction_ids": [r.id for r in inserted],
    }


def _represent_clipped_titles(pages: List[PageText], source_sha256: str) -> List[PageText]:
    """Render only the visually checked titles, for one exact publisher PDF.

    Do not down-rank arbitrary layout qualifications or approve any changes to
    stored rows. The reconciliation gate still checks the resulting candidate.
    """
    if source_sha256 != _CLIPPED_EDITION_SHA256:
        return pages
    from .reconciliation import IncompleteExtraction

    expected = {}
    for number, row, mcid, visible, suffix in _CLIPPED_ROWS:
        qualification = {
            "kind": "tagged_table_cell_overlap",
            "pdf_page": number,
            "table_index": 0,
            "row_label": row,
            "cell_mcids": [mcid],
            "cell_text": f"{visible} {suffix}",
            "disposition": "qualified_embedded_text_visible_fidelity_unconfirmed",
            "requires_human_review": True,
        }
        expected.setdefault(number, []).append(
            (qualification, f"{row} {visible} {suffix}", f"{row} {visible} {_CLIPPED_MARKER}")
        )
    updated = []
    seen = set()
    for page in pages:
        if page.page_number in seen:
            raise IncompleteExtraction("Duplicate Blue Book physical page; rows kept")
        seen.add(page.page_number)
        rules = expected.pop(page.page_number, [])
        if not rules:
            if page.layout_qualifications:
                raise IncompleteExtraction("Unexpected Blue Book layout qualification; rows kept")
            updated.append(page)
            continue
        # JSON preserves the distinction between booleans and integers.
        actual = json.dumps(page.layout_qualifications, sort_keys=True)
        reviewed = json.dumps([q for q, _, _ in rules], sort_keys=True)
        if actual != reviewed:
            raise IncompleteExtraction("Reviewed Blue Book clipped cells differ; rows kept")
        lines = page.text.splitlines()
        for _, embedded, visible in rules:
            if lines.count(embedded) != 1:
                raise IncompleteExtraction("Reviewed Blue Book title is missing or ambiguous; rows kept")
            lines[lines.index(embedded)] = visible
        updated.append(replace(page, text="\n".join(lines), layout_qualifications=[]))
    if expected:
        raise IncompleteExtraction("Reviewed Blue Book pages missing; rows kept")
    return updated


def extract_blue_book(session, doc, settings, *, review=None) -> dict:
    """Extract ``doc`` (a fetched Blue Book) into ``extractions`` rows.

    One row per finding, ``page_number`` = 1-based PDF page. Idempotent: when
    this version of the walk has already read these exact bytes
    (``extraction_is_current``), nothing is re-read. When the bytes moved or
    the walk changed, the rows are reconciled in place by
    ``replace_extractions``, so a finding that survives keeps its row and its
    published audit.

    Returns a stats dict (created / skipped / rejected_cid / votes_seen, and
    the reconciliation counts).
    """
    from models import Extraction

    from ..pdf_artifact import file_identity
    from .reconciliation import IncompleteExtraction

    path = Path(doc.file_path) if doc.file_path else None
    if path is None or not path.exists():
        raise FileNotFoundError(
            f"source document {doc.id} has no local file — fetch it first"
        )

    reviewed_edition = doc.md5 == _CLIPPED_EDITION_MD5
    if reviewed_edition and file_identity(path)["sha256"] != _CLIPPED_EDITION_SHA256:
        raise IncompleteExtraction("Reviewed Blue Book PDF fingerprint differs; rows kept")

    existing = (
        session.query(Extraction)
        .filter(
            Extraction.source_document_id == doc.id,
            Extraction.extractor == EXTRACTOR_ID,
        )
        .count()
    )
    doc_meta = dict(doc.meta or {})
    if existing and extraction_is_current(doc):
        logger.info(
            "Document %s already extracted at md5 %s by walk version %s "
            "(%d rows) — skipping",
            doc.id,
            doc.md5,
            doc_meta["extractor_version"],
            existing,
        )
        return {
            "created": 0,
            "existing": existing,
            "rejected_cid": 0,
            "votes_seen": 0,
            "skipped_unchanged": True,
        }

    pages = read_pages(
        path,
        ocr_enabled=getattr(settings, "audits_ocr_enabled", False),
        ocr_max_pages=getattr(settings, "audits_ocr_max_pages", 30),
    )
    if reviewed_edition:
        actual_sha256 = file_identity(path)["sha256"]
        if actual_sha256 != _CLIPPED_EDITION_SHA256:
            raise IncompleteExtraction("Reviewed Blue Book PDF changed during extraction; rows kept")
        pages = _represent_clipped_titles(pages, actual_sha256)
    result = parse_blue_book(pages, doc.url or "")
    if reviewed_edition and result.fiscal_year_label is None:
        # The publisher's new site serves this file from an address with no
        # year in it. The bytes are the same, so the year is too.
        result.fiscal_year_label = "2024/2025"

    if existing and not result.findings:
        # A walk that suddenly finds nothing in a document it used to read is
        # far likelier broken than the report empty. Replacing would delete
        # every published finding of the document.
        raise EmptyReExtraction(
            f"document {doc.id}: re-read found no finding where {existing} "
            f"row(s) exist (toc entries: {result.votes_seen}); rows kept"
        )

    # The cover is a picture of a title in an unreadable font. It holds no
    # paragraph, so it must not hold back the 914 pages behind it.
    if result.rejected_cid or any(
        p.method == "rejected" and p.page_number != 1 for p in pages
    ):
        raise IncompleteExtraction(f"document {doc.id}: unreadable source text; rows kept")
    if result.skipped_votes:
        raise IncompleteExtraction(f"document {doc.id}: skipped chapters {result.skipped_votes}; rows kept")

    if reviewed_edition and result.missing_paragraphs:
        raise IncompleteExtraction(
            f"document {doc.id}: paragraphs {result.missing_paragraphs[:5]} were not read; rows kept"
        )

    rows = [
        Extraction(
            source_document_id=doc.id,
            page_number=f.pdf_page,
            extracted_json=finding_to_extracted_json(f, result.fiscal_year_label),
            extractor=EXTRACTOR_ID,
            confidence=0.90 if f.method == "pdfplumber" else 0.60,
        )
        for f in result.findings
    ]
    replaced = replace_extractions(
        session, doc, EXTRACTOR_ID, rows, key=blue_book_row_key, review=review
    )
    if existing:
        logger.warning(
            "Re-extracted document %s (%s): %d kept, %d updated, %d new, "
            "%d removed with %d audit row(s)",
            doc.id,
            "md5 changed"
            if doc_meta.get("extracted_md5") != doc.md5
            else f"walk version {doc_meta.get('extractor_version', 1)!r} -> "
            f"{_walk_version(doc)}",
            replaced["kept"],
            replaced["updated"],
            replaced["inserted"],
            replaced["removed"],
            replaced["audits_removed"],
        )

    doc_meta.update(doc.meta or {})  # Keep the accepted reconciliation receipt.
    doc_meta["extracted_md5"] = doc.md5
    doc_meta["extractor_version"] = _walk_version(doc)
    doc_meta["extraction_stats"] = {
        "findings": len(rows),
        "rejected_cid": result.rejected_cid,
        "votes_seen": result.votes_seen,
        "ocr_pages": result.ocr_pages,
        "fiscal_year": result.fiscal_year_label,
        # check_audit_reports_read_whole compares these every night.
        "last_paragraph": result.paragraph_numbers[-1] if result.paragraph_numbers else None,
        "missing_paragraphs": len(result.missing_paragraphs),
        "prior_year_notes": len(result.prior_year_notes),
        "statements": len(result.statements),
        "clean_statements": len(result.clean_statements),
    }
    # Preserve positive conclusions and their exact paragraph/page/subreport
    # lineage without loading them as allegations. This metadata is committed
    # only after the existing reconciliation gate has accepted the candidate.
    doc_meta["clean_statements"] = [
        {**finding_to_extracted_json(f, result.fiscal_year_label),
         "observation_type": "clean_statement", "severity": "INFO"}
        for f in result.clean_statements
    ]
    for name, group, kind in (
        ("prior_year_notes", result.prior_year_notes, "prior_year_note"),
        ("statements", result.statements, "reporting_statement"),
    ):
        doc_meta[name] = [
            {**finding_to_extracted_json(f, result.fiscal_year_label),
             "observation_type": kind, "severity": "INFO"}
            for f in group
        ]
    doc.meta = doc_meta
    session.flush()
    logger.info(
        "Extracted %d findings from document %s (%d votes, %d rejected for "
        "text integrity, %d OCR pages)",
        len(rows),
        doc.id,
        result.votes_seen,
        result.rejected_cid,
        result.ocr_pages,
    )
    return {
        "created": replaced["inserted"],
        "findings": len(rows),
        "kept": replaced["kept"],
        "updated": replaced["updated"],
        "removed": replaced["removed"],
        "audits_removed": replaced["audits_removed"],
        "existing": 0,
        "rejected_cid": result.rejected_cid,
        "votes_seen": result.votes_seen,
        "skipped_unchanged": False,
        "fresh_extraction_ids": replaced["fresh_extraction_ids"],
    }


__all__ = [
    "EXTRACTOR_ID",
    "EXTRACTOR_VERSION",
    "MAX_NUMBER_STEP",
    "EmptyReExtraction",
    "ExtractionStillReferenced",
    "blue_book_row_key",
    "extraction_is_current",
    "is_prior_year_note",
    "is_reporting_statement",
    "prior_year_issues",
    "replace_extractions",
    "BlueBookFinding",
    "BlueBookResult",
    "PageText",
    "cid_ratio",
    "extract_blue_book",
    "fiscal_year_from_url",
    "find_offset",
    "finding_to_extracted_json",
    "parse_blue_book",
    "parse_toc",
    "read_pages",
    "segment_chapter",
    "severity_for",
    "source_hash_of",
]
