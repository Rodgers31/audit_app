"""Publication of the reviewed FY 2026/27 county equitable-share schedules.

The Division of Revenue Act sets the national allocation. The County Allocation
of Revenue Act corroborates the printed total and specifies each county's share.
The latter's county entries sum to one shilling above the printed total.
"""

from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from models import Country, DocumentStatus, DocumentType, Extraction, SourceDocument

PERIOD = "FY 2026/27"
BASIS = "enacted_national_allocation"
PUBLISHER = "Government Printer"
EXTRACTOR = "reviewed_enacted_equitable_share_v1"


@dataclass(frozen=True)
class EnactedSchedule:
    number: int
    title: str
    gazette_number: int
    publication_date: date
    physical_page: int
    printed_page: int
    locator: str
    basis: str
    size_bytes: int
    sha256: str
    md5: str
    printed_amount_kes: int

    @property
    def url(self) -> str:
        return f"https://kenyalaw.org/akn/ke/act/2026/{self.number}/eng@{self.publication_date}/publication"

    @property
    def edition(self) -> str:
        return f"Kenya Gazette Supplement No. {self.gazette_number}, {self.publication_date}"

    def document_metadata(self) -> dict:
        return {
            "edition": self.edition,
            "artifact_sha256": self.sha256,
            "artifact_bytes": self.size_bytes,
            "acquisition": "reviewed_local_gazette_pdf",
        }

    def observation(self) -> dict:
        return {
            "basis": self.basis,
            "period": PERIOD,
            "entity_scope": "national",
            "unit": "kes",
            "locator": self.locator,
            "printed_page": self.printed_page,
            "value": self.printed_amount_kes,
            "artifact_sha256": self.sha256,
        }

    def matches_document(self, document: SourceDocument) -> bool:
        return (
            document.url == self.url
            and document.title == self.title
            and document.publisher == PUBLISHER
            and document.doc_type == DocumentType.OTHER
            and document.status == DocumentStatus.AVAILABLE
            and document.content_type == "application/pdf"
            and document.last_verified_at is not None
            and document.md5 == self.md5
            and document.meta == self.document_metadata()
        )

    def matches_extraction(self, extraction: Extraction) -> bool:
        payload = extraction.extracted_json
        return (
            extraction.extractor == EXTRACTOR
            and extraction.page_number == self.physical_page
            and isinstance(payload, dict)
            and type(payload.get("value")) is int
            and type(payload.get("printed_page")) is int
            and payload == self.observation()
        )

    def citation(self, document: SourceDocument, extraction: Extraction) -> dict:
        return {
            "url": document.url,
            "title": document.title,
            "publisher": document.publisher,
            "edition": self.edition,
            "page": extraction.page_number,
            "printed_page": self.printed_page,
            "locator": self.locator,
            "basis": self.basis,
            "sha256": self.sha256,
            "source_document_id": document.id,
            "extraction_id": extraction.id,
        }


DIVISION_ACT = EnactedSchedule(
    number=17,
    title="Division of Revenue Act, 2026 (No. 17)",
    gazette_number=149,
    publication_date=date(2026, 6, 19),
    physical_page=5,
    printed_page=341,
    locator="Section 4 Schedule, line D",
    basis=BASIS,
    size_bytes=609859,
    sha256="e740ea9983c283081f1654e37ee5836088a3443369e01abb5c1dcdd750585377",
    md5="7a768c850933da678d5b6864e9aa0d08",
    printed_amount_kes=428_000_000_000,
)
COUNTY_ACT = EnactedSchedule(
    number=22,
    title="County Allocation of Revenue Act, 2026 (No. 22)",
    gazette_number=168,
    publication_date=date(2026, 7, 3),
    physical_page=9,
    printed_page=461,
    locator="First Schedule, column G, printed total",
    basis="enacted_county_distribution_printed_total",
    size_bytes=2861571,
    sha256="c45529acc965582c75d89214df301d43cabb5925ab486e095dacd7351b8642fd",
    md5="67393ada31125729f60bbf6e6d38a74b",
    printed_amount_kes=428_000_000_000,
)
SCHEDULES = (DIVISION_ACT, COUNTY_ACT)


def document_rows(session: Session, country_id: int, schedule: EnactedSchedule):
    return session.scalars(select(SourceDocument).where(
        SourceDocument.country_id == country_id, SourceDocument.url == schedule.url,
    ).limit(2)).all()


def extraction_rows(session: Session, document_id: int):
    return session.scalars(select(Extraction).where(
        Extraction.source_document_id == document_id, Extraction.extractor == EXTRACTOR,
    ).limit(2)).all()


def get_enacted_equitable_share(session: Session) -> dict:
    figure = {
        "available": False,
        "value": None,
        "unit": "kes",
        "period": PERIOD,
        "basis": BASIS,
        "source": DIVISION_ACT.title,
        "as_of": None,
        "data_quality": "official",
        "citation": None,
        "supporting_citation": None,
    }
    country_id = session.scalar(select(Country.id).where(Country.iso_code == "KEN"))
    if country_id is None:
        return figure

    citations = []
    values = []
    for schedule in SCHEDULES:
        documents = document_rows(session, country_id, schedule)
        if len(documents) != 1 or not schedule.matches_document(documents[0]):
            return figure
        document = documents[0]
        extractions = extraction_rows(session, document.id)
        if len(extractions) != 1 or not schedule.matches_extraction(extractions[0]):
            return figure
        extraction = extractions[0]
        values.append(extraction.extracted_json["value"])
        citations.append(schedule.citation(document, extraction))
    if values[0] != values[1]:
        return figure

    return {
        **figure,
        "available": True,
        "value": values[0],
        "as_of": DIVISION_ACT.publication_date.isoformat(),
        "citation": citations[0],
        "supporting_citation": citations[1],
    }
