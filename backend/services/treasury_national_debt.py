"""Reviewed Treasury receipts for the gross public and publicly guaranteed debt stock."""

from dataclasses import dataclass
from hashlib import sha256
import json

from models import Country, DocumentStatus, DocumentType, Extraction, SourceDocument

PUBLISHER = "The National Treasury"
PARSER = "treasury-national-debt-september-2026-v1"
EXTRACTOR = "pdf-receipt-v1"
SCOPE = "gross_public_and_publicly_guaranteed_debt"
AS_OF = "2026-09-30"


@dataclass(frozen=True)
class Edition:
    title: str
    url: str
    digest: str
    size: int
    page: int
    manifest_digest: str

    @property
    def metadata(self):
        return {"dataset": PARSER, "as_of": AS_OF, "sha256": self.digest}

    def source(self):
        return {
            "publisher": PUBLISHER, "title": self.title, "url": self.url,
            "page": self.page, "sha256": self.digest,
        }


MONTHLY = Edition(
    "Public Debt Bulletin, September 2026",
    "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/September%202026%20Monthly%20Bulletin.pdf",
    "08198fe4ab625bdee82551a07cef5f93d7cde820949a0ee25611b9ff30568e4c",
    478_926, 1, "23794a56e4df156682a2f616bbb4f09797d703d351fb23c52b5e989b8c8eb6b7",
)
QEBR = Edition(
    "First Quarterly Economic and Budgetary Review, FY 2026/27",
    "https://www.treasury.go.ke/sites/default/files/QEBRs/First%20QEBR%20Report%20in%20FY%202026-27.pdf",
    "7ea2871a10f173db8fea4c5f237c07c407d7cc7dd9dfff4c03164c9319b6f5f3",
    3_990_113, 36, "a202717efe2132a366912ec1abd1d229a51d7571eb4443b608cb52ffa7e5d774",
)
EDITIONS = (MONTHLY, QEBR)


def manifest_digest(observations):
    return sha256(json.dumps(observations, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def exact_acquisition(receipt, edition):
    if not isinstance(receipt, dict):
        return False
    byte_check = receipt.get("byte_check")
    request = receipt.get("request")
    return (
        isinstance(byte_check, dict) and isinstance(request, dict)
        and request.get("method") == "GET" and request.get("url") == edition.url
        and receipt.get("request_url") == receipt.get("response_url") == edition.url
        and receipt.get("status") == 200 and receipt.get("source_kind") == "pdf"
        and receipt.get("byte_size") == edition.size and receipt.get("digest") == edition.digest
        and receipt.get("storage_key") == edition.digest
        and byte_check.get("status") == "matched" and byte_check.get("sha256") == edition.digest
    )


def read_receipt(receipt, edition):
    if not exact_acquisition(receipt, edition) or receipt.get("parser_version") != PARSER:
        return None
    rows = receipt.get("observations")
    if not isinstance(rows, list) or len(rows) != 1 or not isinstance(rows[0], dict):
        return None
    try:
        if manifest_digest(rows) != edition.manifest_digest:
            return None
    except (TypeError, ValueError):
        return None
    return rows[0]


def observation_from_receipt(receipt):
    row = read_receipt(receipt, MONTHLY)
    return {**row, "source": MONTHLY.source()} if row is not None else None


def latest_treasury_stock_edition(db):
    """Return the reviewed stock and its monthly document ID when both editions qualify."""
    rows = (
        db.query(SourceDocument, Extraction)
        .join(Country, SourceDocument.country_id == Country.id)
        .outerjoin(Extraction, Extraction.source_document_id == SourceDocument.id)
        .filter(Country.iso_code == "KEN", SourceDocument.url.in_(edition.url for edition in EDITIONS))
        .limit(3).all()
    )
    if len(rows) != len(EDITIONS):
        return None
    receipts = {}
    for edition in EDITIONS:
        pairs = [(doc, ext) for doc, ext in rows if doc.url == edition.url]
        if len(pairs) != 1:
            return None
        document, extraction = pairs[0]
        if (
            document.publisher != PUBLISHER or document.title != edition.title
            or document.status != DocumentStatus.AVAILABLE or document.doc_type != DocumentType.REPORT
            or document.http_status != 200 or document.meta != edition.metadata
            or extraction is None or extraction.extractor != EXTRACTOR or extraction.page_number != edition.page
            or not isinstance(extraction.extracted_json, dict)
        ):
            return None
        receipts[edition] = (document.id, extraction.extracted_json.get("response_receipt"))

    monthly_document_id, monthly_receipt = receipts[MONTHLY]
    monthly = observation_from_receipt(monthly_receipt)
    quarterly = read_receipt(receipts[QEBR][1], QEBR)
    if monthly is None or quarterly is None or monthly["corroboration"] != {**quarterly, "source": QEBR.source()}:
        return None
    return monthly, monthly_document_id


def latest_treasury_observation(db):
    edition = latest_treasury_stock_edition(db)
    return edition[0] if edition is not None else None
